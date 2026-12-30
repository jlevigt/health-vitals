import { type HttpMetrics, normalizeRoute } from "@health-vitals/platform/metrics";
import type { Request, RequestHandler } from "express";

export interface MetricsMiddlewareOptions {
  unmatchedRouteLabel?: string;
}

function resolveRouteLabel(req: Request, statusCode: number, unmatchedRouteLabel: string): string {
  const matchedPath: unknown = req.route?.path;
  if (typeof matchedPath === "string") {
    return normalizeRoute(`${req.baseUrl || ""}${matchedPath}`);
  }
  if (statusCode === 404) {
    return unmatchedRouteLabel;
  }
  return normalizeRoute(req.originalUrl || req.path || "/");
}

/**
 * Express middleware recording HTTP RED metrics (`http_requests_total` and
 * `http_request_duration_seconds`) with bounded, normalized route labels.
 */
export function createMetricsMiddleware(
  httpMetrics: HttpMetrics,
  options: MetricsMiddlewareOptions = {},
): RequestHandler {
  const unmatchedRouteLabel = options.unmatchedRouteLabel ?? "/unmatched";

  return (req, res, next) => {
    const startNs = process.hrtime.bigint();
    let recorded = false;

    const record = (): void => {
      if (recorded) {
        return;
      }
      recorded = true;
      const elapsedNs = process.hrtime.bigint() - startNs;
      const durationSeconds = Math.max(0, Number(elapsedNs) / 1e9);
      const route = resolveRouteLabel(req, res.statusCode, unmatchedRouteLabel);

      httpMetrics.recordRequest({
        method: req.method,
        route,
        statusCode: res.statusCode,
        durationSeconds,
      });
    };

    res.on("finish", record);
    next();
  };
}
