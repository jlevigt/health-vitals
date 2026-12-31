import {
  type HttpTelemetry,
  normalizeHttpRoute,
  type Span,
  SpanKind,
  SpanStatusCode,
  type Tracer,
  withExtractedTraceparent,
} from "@health-vitals/platform/telemetry";
import type { NextFunction, Request, RequestHandler, Response } from "express";

function readTraceparentHeader(raw: string | string[] | undefined): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function resolveMatchedRoute(req: Request): string | undefined {
  const routePath = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof routePath !== "string" || routePath.length === 0) {
    return undefined;
  }
  const baseUrl = typeof req.baseUrl === "string" ? req.baseUrl : "";
  return `${baseUrl}${routePath}`;
}

function resolveFinalRoute(req: Request, statusCode: number): string {
  const matchedRoute = resolveMatchedRoute(req);
  if (statusCode === 404 && !matchedRoute) {
    return "/unmatched";
  }
  return normalizeHttpRoute(req.originalUrl || req.url, matchedRoute);
}

function finalizeHttpSpan(
  span: Span,
  req: Request,
  res: Response,
  httpTelemetry: HttpTelemetry,
  method: string,
  startNs: bigint,
): void {
  const statusCode = res.statusCode;
  const durationSeconds = Math.max(0, Number(process.hrtime.bigint() - startNs) / 1e9);
  const route = resolveFinalRoute(req, statusCode);

  span.updateName(`${method} ${route}`);
  span.setAttribute("http.route", route);
  span.setAttribute("http.response.status_code", statusCode);
  span.setStatus({ code: statusCode >= 500 ? SpanStatusCode.ERROR : SpanStatusCode.OK });
  span.end();

  httpTelemetry.recordRequest({
    method,
    route,
    statusCode,
    durationSeconds,
  });
}

export function createTelemetryMiddleware(
  tracer: Tracer,
  httpTelemetry: HttpTelemetry,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startNs = process.hrtime.bigint();
    const traceparent = readTraceparentHeader(req.headers.traceparent);
    const method = req.method.toUpperCase();
    const initialRoute = normalizeHttpRoute(req.originalUrl || req.url);

    withExtractedTraceparent(traceparent, () => {
      tracer.startActiveSpan(
        `${method} ${initialRoute}`,
        {
          kind: SpanKind.SERVER,
          attributes: {
            "http.request.method": method,
            "url.path": initialRoute,
          },
        },
        (span) => {
          let finished = false;
          const onDone = () => {
            if (finished) {
              return;
            }
            finished = true;
            finalizeHttpSpan(span, req, res, httpTelemetry, method, startNs);
          };

          res.once("finish", onDone);
          res.once("close", onDone);
          next();
        },
      );
    });
  };
}
