import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import type { Logger } from "@health-vitals/platform";
import express from "express";
import request from "supertest";
import { createRateLimiter, resolveClientIp } from "./rate-limit.middleware.ts";

function createLoggerMock() {
  const warn = mock(() => {});
  const logger: Logger = {
    info: mock(() => {}),
    warn,
    error: mock(() => {}),
    debug: mock(() => {}),
    child: mock(() => logger),
  };
  return { logger, warn };
}

function createTestApp(
  limiterOptions: Omit<Parameters<typeof createRateLimiter>[0], "logger">,
  logger: Logger,
) {
  const app = express();
  app.set("trust proxy", 1);
  app.use("/auth/login", createRateLimiter({ ...limiterOptions, logger }));
  app.post("/auth/login", (_req, res) => {
    res.status(200).json({ ok: true });
  });
  return app;
}

describe("createRateLimiter middleware", () => {
  let dateNowSpy: ReturnType<typeof spyOn> | null = null;

  afterEach(() => {
    dateNowSpy?.mockRestore();
    dateNowSpy = null;
  });

  it("allows requests under the limit and sets X-RateLimit headers", async () => {
    const now = 1_700_000_000_000;
    dateNowSpy = spyOn(Date, "now").mockReturnValue(now);

    const { logger, warn } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 60_000, maxRequests: 3, keyPrefix: "auth-strict" },
      logger,
    );

    const res1 = await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.10");
    expect(res1.status).toBe(200);
    expect(res1.headers["x-ratelimit-limit"]).toBe("3");
    expect(res1.headers["x-ratelimit-remaining"]).toBe("2");
    expect(res1.headers["x-ratelimit-reset"]).toBe(String(Math.ceil((now + 60_000) / 1000)));
    expect(res1.headers["retry-after"]).toBeUndefined();

    const res2 = await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.10");
    expect(res2.status).toBe(200);
    expect(res2.headers["x-ratelimit-remaining"]).toBe("1");

    const res3 = await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.10");
    expect(res3.status).toBe(200);
    expect(res3.headers["x-ratelimit-remaining"]).toBe("0");

    expect(warn).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After, rate-limit headers, and structured warn log on burst", async () => {
    let currentTime = 1_700_000_000_000;
    dateNowSpy = spyOn(Date, "now").mockImplementation(() => currentTime);

    const { logger, warn } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 60_000, maxRequests: 2, keyPrefix: "auth-strict" },
      logger,
    );

    await request(app).post("/auth/login").set("X-Forwarded-For", "198.51.100.5");
    await request(app).post("/auth/login").set("X-Forwarded-For", "198.51.100.5");

    // Advance 15 seconds into the 60s window -> 45s remaining
    currentTime += 15_000;
    const blocked = await request(app).post("/auth/login").set("X-Forwarded-For", "198.51.100.5");

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ message: "Too many requests, please try again later." });
    expect(blocked.headers["x-ratelimit-limit"]).toBe("2");
    expect(blocked.headers["x-ratelimit-remaining"]).toBe("0");
    expect(blocked.headers["x-ratelimit-reset"]).toBe(
      String(Math.ceil((1_700_000_000_000 + 60_000) / 1000)),
    );
    expect(blocked.headers["retry-after"]).toBe("45");

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("Auth rate limit exceeded", {
      keyPrefix: "auth-strict",
      ip: "198.51.100.5",
      path: "/auth/login",
      limit: 2,
      windowMs: 60_000,
      retryAfterSeconds: 45,
    });
  });

  it("resets the counter once the window expires", async () => {
    let currentTime = 1_700_000_000_000;
    dateNowSpy = spyOn(Date, "now").mockImplementation(() => currentTime);

    const { logger } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 10_000, maxRequests: 1, keyPrefix: "auth-strict" },
      logger,
    );

    const first = await request(app).post("/auth/login").set("X-Forwarded-For", "198.51.100.20");
    expect(first.status).toBe(200);

    const limited = await request(app).post("/auth/login").set("X-Forwarded-For", "198.51.100.20");
    expect(limited.status).toBe(429);

    // Advance past window expiry
    currentTime += 10_000;
    const afterReset = await request(app)
      .post("/auth/login")
      .set("X-Forwarded-For", "198.51.100.20");
    expect(afterReset.status).toBe(200);
    expect(afterReset.headers["x-ratelimit-remaining"]).toBe("0");
  });

  it("enforces maxTrackedKeys by pruning expired entries first and evicting oldest active entries", async () => {
    let currentTime = 1_700_000_000_000;
    dateNowSpy = spyOn(Date, "now").mockImplementation(() => currentTime);

    const { logger } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 60_000, maxRequests: 1, keyPrefix: "auth-strict", maxTrackedKeys: 2 },
      logger,
    );

    // Track IP A and IP B (reaches cap of 2)
    expect(
      (await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.1")).status,
    ).toBe(200);
    currentTime += 1_000;
    expect(
      (await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.2")).status,
    ).toBe(200);

    // IP C arrives while A and B are active -> oldest (A) is evicted, B stays tracked
    currentTime += 1_000;
    expect(
      (await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.3")).status,
    ).toBe(200);

    // B is still tracked and must be rate limited
    expect(
      (await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.2")).status,
    ).toBe(429);

    // Now advance time so B expires (inserted at t+1s -> expires at t+61s), while C (inserted at t+2s -> expires at t+62s) is still active
    currentTime = 1_700_000_061_000;
    // New IP D arrives -> expired B should be pruned, C must NOT be evicted
    expect(
      (await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.4")).status,
    ).toBe(200);
    expect(
      (await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.3")).status,
    ).toBe(429);
  });

  it("bypasses rate limiting completely when enabled is false", async () => {
    const { logger, warn } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 60_000, maxRequests: 1, keyPrefix: "auth-strict", enabled: false },
      logger,
    );

    const res1 = await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.50");
    const res2 = await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.50");
    const res3 = await request(app).post("/auth/login").set("X-Forwarded-For", "203.0.113.50");

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res3.status).toBe(200);
    expect(res1.headers["x-ratelimit-limit"]).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it("uses independent buckets for distinct Fly-Client-IP headers sharing the same req.ip", async () => {
    const { logger, warn } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 60_000, maxRequests: 1, keyPrefix: "auth-strict" },
      logger,
    );

    const sharedEdgeIp = "198.51.100.1";

    const clientAFirst = await request(app)
      .post("/auth/login")
      .set("X-Forwarded-For", sharedEdgeIp)
      .set("Fly-Client-IP", "203.0.113.10");
    expect(clientAFirst.status).toBe(200);

    const clientBFirst = await request(app)
      .post("/auth/login")
      .set("X-Forwarded-For", sharedEdgeIp)
      .set("Fly-Client-IP", "203.0.113.20");
    expect(clientBFirst.status).toBe(200);

    const clientASecond = await request(app)
      .post("/auth/login")
      .set("X-Forwarded-For", sharedEdgeIp)
      .set("Fly-Client-IP", "203.0.113.10");
    expect(clientASecond.status).toBe(429);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "Auth rate limit exceeded",
      expect.objectContaining({
        ip: "203.0.113.10",
      }),
    );
  });

  it("falls back to req.ip when Fly-Client-IP is empty or whitespace", async () => {
    const { logger, warn } = createLoggerMock();
    const app = createTestApp(
      { windowMs: 60_000, maxRequests: 1, keyPrefix: "auth-strict" },
      logger,
    );

    const first = await request(app)
      .post("/auth/login")
      .set("X-Forwarded-For", "198.51.100.77")
      .set("Fly-Client-IP", "   ");
    expect(first.status).toBe(200);

    const second = await request(app).post("/auth/login").set("X-Forwarded-For", "198.51.100.77");
    expect(second.status).toBe(429);
    expect(warn).toHaveBeenCalledWith(
      "Auth rate limit exceeded",
      expect.objectContaining({
        ip: "198.51.100.77",
      }),
    );
  });
});

describe("resolveClientIp", () => {
  it("prefers trimmed Fly-Client-IP string header", () => {
    expect(
      resolveClientIp({
        headers: { "fly-client-ip": "  203.0.113.42  " },
        ip: "198.51.100.1",
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("203.0.113.42");
  });

  it("uses the first entry when Fly-Client-IP header is an array", () => {
    expect(
      resolveClientIp({
        headers: { "fly-client-ip": [" 203.0.113.43 ", "203.0.113.44"] },
        ip: "198.51.100.1",
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("203.0.113.43");
  });

  it("falls back to req.ip when Fly-Client-IP is absent, blank, or an empty/blank array", () => {
    expect(
      resolveClientIp({
        headers: {},
        ip: "198.51.100.10",
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("198.51.100.10");

    expect(
      resolveClientIp({
        headers: { "fly-client-ip": "   " },
        ip: "198.51.100.11",
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("198.51.100.11");

    expect(
      resolveClientIp({
        headers: { "fly-client-ip": [] },
        ip: "198.51.100.12",
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("198.51.100.12");

    expect(
      resolveClientIp({
        headers: { "fly-client-ip": ["  ", "203.0.113.99"] },
        ip: "198.51.100.13",
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("198.51.100.13");
  });

  it("falls back to socket.remoteAddress and then unknown", () => {
    expect(
      resolveClientIp({
        headers: {},
        ip: undefined,
        socket: { remoteAddress: "10.0.0.5" },
      }),
    ).toBe("10.0.0.5");

    expect(
      resolveClientIp({
        headers: {},
        ip: "",
        socket: { remoteAddress: undefined },
      }),
    ).toBe("unknown");

    expect(
      resolveClientIp({
        headers: {},
      }),
    ).toBe("unknown");
  });
});
