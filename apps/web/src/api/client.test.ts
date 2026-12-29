import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

describe("web api client", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;

    globalThis.window = {
      location: {
        pathname: "/login",
        href: "http://localhost:5173/login",
      },
    } as unknown as Window & typeof globalThis;

    process.env.VITE_API_URL = "http://localhost:3000";
  });

  afterEach(async () => {
    const { clearAccessToken } = await import("./client.ts");
    clearAccessToken();
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
    globalThis.window = originalWindow;
  });

  it("does not trigger /v1/auth/refresh or reload /login when POST /v1/auth/login returns 401", async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = mock(async (input: string | URL | Request) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify({ message: "Invalid credentials" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { api } = await import("./client.ts");

    await expect(
      api.post("/v1/auth/login", { email: "bad@example.com", password: "wrong" }),
    ).rejects.toThrow("Invalid credentials");

    expect(calledUrls).toEqual(["http://localhost:3000/v1/auth/login"]);
    expect(globalThis.window.location.href).toBe("http://localhost:5173/login");
  });

  it("stores access tokens only in memory and injects Authorization header", async () => {
    const capturedAuthHeaders: Array<string | null> = [];
    globalThis.fetch = mock(async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      capturedAuthHeaders.push(headers.get("Authorization"));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { api, clearAccessToken, getAccessToken, setAccessToken } = await import("./client.ts");

    expect(getAccessToken()).toBeNull();
    setAccessToken("in-memory-jwt-1");
    expect(getAccessToken()).toBe("in-memory-jwt-1");
    expect(store.has("accessToken")).toBe(false);

    await api.get("/v1/reports");
    expect(capturedAuthHeaders).toEqual(["Bearer in-memory-jwt-1"]);
    expect(store.has("accessToken")).toBe(false);

    clearAccessToken();
    expect(getAccessToken()).toBeNull();
  });

  it("refreshes an expired token in memory on 401 without writing to localStorage", async () => {
    const calls: Array<{ url: string; auth: string | null; credentials?: RequestCredentials }> = [];
    let reportAttempts = 0;

    globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get("Authorization"), credentials: init?.credentials });

      if (url === "http://localhost:3000/v1/reports") {
        reportAttempts += 1;
        if (reportAttempts === 1) {
          return new Response(JSON.stringify({ message: "Token expired" }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify([{ id: "report-1" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (url === "http://localhost:3000/v1/auth/refresh") {
        return new Response(JSON.stringify({ accessToken: "refreshed-jwt-2" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;

    const { api, getAccessToken, setAccessToken } = await import("./client.ts");
    setAccessToken("expired-jwt-1");

    const result = await api.get<Array<{ id: string }>>("/v1/reports");

    expect(result.data).toEqual([{ id: "report-1" }]);
    expect(getAccessToken()).toBe("refreshed-jwt-2");
    expect(store.has("accessToken")).toBe(false);
    expect(calls).toEqual([
      {
        url: "http://localhost:3000/v1/reports",
        auth: "Bearer expired-jwt-1",
        credentials: "include",
      },
      {
        url: "http://localhost:3000/v1/auth/refresh",
        auth: null,
        credentials: "include",
      },
      {
        url: "http://localhost:3000/v1/reports",
        auth: "Bearer refreshed-jwt-2",
        credentials: "include",
      },
    ]);
  });

  it("clears in-memory token and legacy localStorage entries and redirects when refresh fails", async () => {
    globalThis.window.location.pathname = "/dashboard";
    globalThis.window.location.href = "http://localhost:5173/dashboard";
    store.set("accessToken", "legacy-jwt");
    store.set("user", JSON.stringify({ id: "u1", email: "a@b.com" }));

    globalThis.fetch = mock(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "http://localhost:3000/v1/reports") {
        return new Response(JSON.stringify({ message: "Unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ message: "Refresh failed" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { api, getAccessToken, setAccessToken } = await import("./client.ts");
    setAccessToken("expired-jwt");

    await expect(api.get("/v1/reports")).rejects.toThrow("Refresh failed");
    expect(getAccessToken()).toBeNull();
    expect(store.has("accessToken")).toBe(false);
    expect(store.has("user")).toBe(false);
    expect(globalThis.window.location.href).toBe("/login");
  });

  it("coalesces concurrent 401 refreshes into a single POST /v1/auth/refresh request", async () => {
    let refreshCount = 0;
    const seenRetriedTokens: Array<string | null> = [];

    globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get("Authorization");

      if (url === "http://localhost:3000/v1/auth/refresh") {
        refreshCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return new Response(JSON.stringify({ accessToken: "shared-fresh-jwt" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (auth === "Bearer shared-fresh-jwt") {
        seenRetriedTokens.push(auth);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ message: "Expired" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { api, setAccessToken } = await import("./client.ts");
    setAccessToken("stale-jwt");

    const [first, second] = await Promise.all([api.get("/v1/reports"), api.get("/v1/files")]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(refreshCount).toBe(1);
    expect(seenRetriedTokens).toEqual(["Bearer shared-fresh-jwt", "Bearer shared-fresh-jwt"]);
    expect(store.has("accessToken")).toBe(false);
  });
});
