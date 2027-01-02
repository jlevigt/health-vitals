import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { createUser, setupDom } from "@/test/dom";

process.env.VITE_API_URL = "http://localhost:3000";

function buildFakeJwt(sub: string): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })).replace(/=+$/, "");
  const payload = btoa(JSON.stringify({ sub })).replace(/=+$/, "");
  return `${header}.${payload}.signature`;
}

function AuthConsumer() {
  const { user, loading, signedOutVoluntarily, login, logout } = useAuth();
  if (loading) {
    return <div>loading</div>;
  }
  return (
    <div>
      <span data-testid="user-state">
        {user ? `${user.id}|${user.email}|${user.name ?? ""}` : "anon"}
      </span>
      <span data-testid="signed-out-flag">{signedOutVoluntarily ? "yes" : "no"}</span>
      <button
        type="button"
        onClick={() =>
          login("manual-login-jwt", { id: "u-login", email: "login@example.com", name: "Ada" })
        }
      >
        login
      </button>
      <button type="button" onClick={() => void logout()}>
        logout
      </button>
    </div>
  );
}

let useAuth: typeof import("./AuthContext.tsx").useAuth;
let AuthProvider: typeof import("./AuthContext.tsx").AuthProvider;
let getAccessToken: typeof import("@/api/client.ts").getAccessToken;
let clearAccessToken: typeof import("@/api/client.ts").clearAccessToken;

describe("AuthContext", () => {
  setupDom();
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    ({ AuthProvider, useAuth } = await import("./AuthContext.tsx"));
    ({ getAccessToken, clearAccessToken } = await import("@/api/client.ts"));
    clearAccessToken();
    localStorage.clear();
  });

  afterEach(() => {
    clearAccessToken();
    globalThis.fetch = originalFetch;
    localStorage.clear();
  });

  it("bootstraps session via POST /v1/auth/refresh with credentials and hydrates user when response includes user", async () => {
    localStorage.setItem("accessToken", "legacy-local-jwt");
    let capturedUrl = "";
    let capturedCredentials: RequestCredentials | undefined;

    globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedCredentials = init?.credentials;
      return new Response(
        JSON.stringify({
          accessToken: "fresh-jwt-1",
          user: { id: "u-1", email: "user@example.com", name: "Grace" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe("u-1|user@example.com|Grace");
    });

    expect(capturedUrl).toBe("http://localhost:3000/v1/auth/refresh");
    expect(capturedCredentials).toBe("include");
    expect(getAccessToken()).toBe("fresh-jwt-1");
    expect(localStorage.getItem("accessToken")).toBeNull();
  });

  it("hydrates cached matching user when /v1/auth/refresh returns only accessToken", async () => {
    const userId = "11111111-2222-3333-4444-555555555555";
    const token = buildFakeJwt(userId);
    localStorage.setItem(
      "user",
      JSON.stringify({ id: userId, email: "cached@example.com", name: "Cached" }),
    );

    globalThis.fetch = mock(async () => {
      return new Response(JSON.stringify({ accessToken: token }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe(`${userId}|cached@example.com|Cached`);
    });

    expect(getAccessToken()).toBe(token);
    expect(localStorage.getItem("accessToken")).toBeNull();
  });

  it("falls back to JWT subject when /v1/auth/refresh returns only accessToken and localStorage is empty", async () => {
    const userId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const token = buildFakeJwt(userId);

    globalThis.fetch = mock(async () => {
      return new Response(JSON.stringify({ accessToken: token }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe(`${userId}||`);
    });

    expect(getAccessToken()).toBe(token);
    expect(localStorage.getItem("accessToken")).toBeNull();
  });

  it("fails closed when /v1/auth/refresh returns a non-JWT token with no user or cached profile", async () => {
    globalThis.fetch = mock(async () => {
      return new Response(JSON.stringify({ accessToken: "opaque-token-without-sub" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe("anon");
    });

    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();
  });

  it("clears auth state when bootstrap refresh returns 401", async () => {
    localStorage.setItem("accessToken", "legacy-jwt");
    localStorage.setItem("user", JSON.stringify({ id: "stale", email: "stale@example.com" }));

    globalThis.fetch = mock(async () => {
      return new Response(JSON.stringify({ message: "Refresh token not found" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe("anon");
    });

    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem("accessToken")).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();
  });

  it("deduplicates StrictMode double-mount bootstrap refresh into a single request", async () => {
    let refreshCalls = 0;
    const token = buildFakeJwt("strict-user");

    globalThis.fetch = mock(async () => {
      refreshCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(
        JSON.stringify({
          accessToken: token,
          user: { id: "strict-user", email: "strict@example.com", name: "Strict" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const { getByTestId } = render(
      <StrictMode>
        <AuthProvider>
          <AuthConsumer />
        </AuthProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe("strict-user|strict@example.com|Strict");
    });

    expect(refreshCalls).toBe(1);
  });

  it("sets in-memory token on login and clears everything on logout", async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = mock(async (input: string | URL | Request) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.endsWith("/v1/auth/refresh")) {
        return new Response(JSON.stringify({ message: "No cookie" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ message: "Logout failed" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const user = createUser();
    const { getByTestId, getByRole } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe("anon");
    });

    await user.click(getByRole("button", { name: "login" }));
    expect(getByTestId("user-state").textContent).toBe("u-login|login@example.com|Ada");
    expect(getByTestId("signed-out-flag").textContent).toBe("no");
    expect(getAccessToken()).toBe("manual-login-jwt");
    expect(localStorage.getItem("accessToken")).toBeNull();

    await user.click(getByRole("button", { name: "logout" }));
    await waitFor(() => {
      expect(getByTestId("user-state").textContent).toBe("anon");
    });
    expect(getByTestId("signed-out-flag").textContent).toBe("yes");
    expect(calledUrls).toContain("http://localhost:3000/v1/auth/logout");
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem("accessToken")).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();

    await user.click(getByRole("button", { name: "login" }));
    expect(getByTestId("signed-out-flag").textContent).toBe("no");
  });
});
