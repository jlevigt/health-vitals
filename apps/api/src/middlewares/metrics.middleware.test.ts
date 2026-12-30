import { describe, expect, it, mock } from "bun:test";
import { createHttpMetrics, MetricsRegistry } from "@health-vitals/platform/metrics";
import type { NextFunction, Request, Response } from "express";
import { createMetricsMiddleware } from "./metrics.middleware.ts";

function invokeMiddleware(
  req: Partial<Request>,
  statusCode: number,
  options?: { unmatchedRouteLabel?: string },
) {
  const registry = new MetricsRegistry();
  const httpMetrics = createHttpMetrics(registry);
  const middleware = createMetricsMiddleware(httpMetrics, options);

  const listeners = new Map<string, Array<() => void>>();
  const res = {
    statusCode,
    on(event: string, listener: () => void) {
      const existing = listeners.get(event) ?? [];
      existing.push(listener);
      listeners.set(event, existing);
      return res;
    },
  } as unknown as Response;

  const next = mock(() => {}) as unknown as NextFunction;
  middleware(req as Request, res, next);

  for (const listener of listeners.get("finish") ?? []) {
    listener();
    // Second emit verifies double-recording guard
    listener();
  }

  return { output: registry.collect(), next };
}

describe("createMetricsMiddleware", () => {
  it("records matched Express route patterns without dynamic IDs", () => {
    const { output, next } = invokeMiddleware(
      {
        method: "GET",
        baseUrl: "/v1/files",
        route: { path: "/:id" },
        originalUrl: "/v1/files/550e8400-e29b-41d4-a716-446655440000",
      },
      200,
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(output).toContain(
      'http_requests_total{method="GET",route="/v1/files/:id",status_code="200"} 1',
    );
    expect(output).toContain(
      'http_request_duration_seconds_count{method="GET",route="/v1/files/:id",status_code="200"} 1',
    );
  });

  it("collapses unmatched 404 requests to /unmatched to bound cardinality", () => {
    const { output } = invokeMiddleware(
      {
        method: "GET",
        originalUrl: "/random-scanner-probe-12345",
      },
      404,
    );

    expect(output).toContain(
      'http_requests_total{method="GET",route="/unmatched",status_code="404"} 1',
    );
  });

  it("falls back to normalized originalUrl when route is missing on non-404 responses", () => {
    const { output } = invokeMiddleware(
      {
        method: "POST",
        originalUrl: "/v1/files/550e8400-e29b-41d4-a716-446655440000/reprocess?force=true",
      },
      429,
    );

    expect(output).toContain(
      'http_requests_total{method="POST",route="/v1/files/:id/reprocess",status_code="429"} 1',
    );
  });
});
