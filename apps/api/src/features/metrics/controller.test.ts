import { describe, expect, it } from "bun:test";
import { MetricsRegistry, PROMETHEUS_CONTENT_TYPE } from "@health-vitals/platform/metrics";
import type { Request, Response } from "express";
import { isAuthorizedBearerToken, MetricsController } from "./controller.ts";

function createResponseMock() {
  let statusCode = 200;
  let body: unknown;
  const headers = new Map<string, string>();

  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
    send(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeader: (name: string) => headers.get(name.toLowerCase()),
  };
}

function createController(token: string | undefined) {
  const registry = new MetricsRegistry();
  const counter = registry.createCounter({ name: "test_total", help: "Test counter" });
  counter.inc();
  return new MetricsController({ registry, getToken: () => token });
}

describe("MetricsController Bearer authentication", () => {
  it("validates bearer tokens in constant time and rejects malformed headers", () => {
    expect(isAuthorizedBearerToken("Bearer secret-123", "secret-123")).toBe(true);
    expect(isAuthorizedBearerToken("bearer secret-123", "secret-123")).toBe(true);
    expect(isAuthorizedBearerToken("Bearer wrong", "secret-123")).toBe(false);
    expect(isAuthorizedBearerToken("Bearer secret-12", "secret-123")).toBe(false);
    expect(isAuthorizedBearerToken("Basic secret-123", "secret-123")).toBe(false);
    expect(isAuthorizedBearerToken("Bearer ", "secret-123")).toBe(false);
    expect(isAuthorizedBearerToken(undefined, "secret-123")).toBe(false);
  });

  it("returns 404 when METRICS_TOKEN is unset or empty", () => {
    const unsetResponse = createResponseMock();
    createController(undefined).handle({ headers: {} } as Request, unsetResponse.res);
    expect(unsetResponse.getStatus()).toBe(404);

    const emptyResponse = createResponseMock();
    createController("   ").handle(
      { headers: { authorization: "Bearer anything" } } as Request,
      emptyResponse.res,
    );
    expect(emptyResponse.getStatus()).toBe(404);
  });

  it("returns 401 with WWW-Authenticate when Authorization header is missing or invalid", () => {
    const controller = createController("super-secret-metrics-token");

    const missing = createResponseMock();
    controller.handle({ headers: {} } as Request, missing.res);
    expect(missing.getStatus()).toBe(401);
    expect(missing.getHeader("www-authenticate")).toBe("Bearer");

    const wrong = createResponseMock();
    controller.handle({ headers: { authorization: "Bearer wrong-token" } } as Request, wrong.res);
    expect(wrong.getStatus()).toBe(401);
    expect(wrong.getHeader("www-authenticate")).toBe("Bearer");
  });

  it("returns 200 Prometheus text format when Bearer token matches", () => {
    const controller = createController("super-secret-metrics-token");
    const response = createResponseMock();

    controller.handle(
      { headers: { authorization: "Bearer super-secret-metrics-token" } } as Request,
      response.res,
    );

    expect(response.getStatus()).toBe(200);
    expect(response.getHeader("content-type")).toBe(PROMETHEUS_CONTENT_TYPE);
    expect(response.getHeader("cache-control")).toBe("no-store");
    expect(String(response.getBody())).toContain("test_total 1");
  });
});
