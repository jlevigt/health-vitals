import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { CorrelationIdSchema } from "@health-vitals/contracts";
import { apiEnv as env } from "@health-vitals/platform/config/env";
import { getActiveTraceFields } from "@health-vitals/platform/telemetry";
import type { NextFunction, Request, Response } from "express";
import type { Logger as PinoLogger } from "pino";
import pino from "pino";
import { pinoHttp } from "pino-http";

export const REQUEST_ID_HEADER = "x-request-id";
export const REQUEST_ID_RESPONSE_HEADER = "X-Request-Id";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export type CorrelatedRequest = Pick<IncomingMessage, "headers" | "id"> & {
  requestId?: string;
};

/**
 * Resolve a safe correlation ID from an incoming X-Request-Id header,
 * or generate a fresh UUIDv4 when missing, oversized, or containing unsafe characters.
 */
export function resolveRequestId(rawHeader: string | string[] | undefined): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    const parsed = CorrelationIdSchema.safeParse(trimmed);
    if (parsed.success) {
      return parsed.data;
    }
  }
  return randomUUID();
}

/**
 * Read the correlation ID bound to the current HTTP request by httpLogger.
 */
export function getRequestId(req: CorrelatedRequest): string | undefined {
  if (typeof req.requestId === "string" && req.requestId.length > 0) {
    return req.requestId;
  }
  if (typeof req.id === "string" && req.id.length > 0) {
    return req.id;
  }
  return undefined;
}

export function createHttpLogger(baseLogger: PinoLogger) {
  return pinoHttp({
    logger: baseLogger,
    genReqId(req, res) {
      const requestId = resolveRequestId(req.headers[REQUEST_ID_HEADER]);
      res.setHeader(REQUEST_ID_RESPONSE_HEADER, requestId);
      (req as CorrelatedRequest).requestId = requestId;
      return requestId;
    },
    customAttributeKeys: {
      reqId: "requestId",
    },
    customProps(req) {
      const requestId = getRequestId(req);
      const traceFields = getActiveTraceFields();
      return {
        ...(requestId ? { requestId } : {}),
        ...traceFields,
      };
    },
  });
}

let cachedHttpLogger: ReturnType<typeof createHttpLogger> | null = null;

function getDefaultHttpLogger(): ReturnType<typeof createHttpLogger> {
  if (!cachedHttpLogger) {
    // Initialize lazily so importing correlation helpers in isolated unit tests
    // does not trigger full apiEnv validation when no .env is loaded.
    const pinoInstance = pino({
      name: "http",
      level: env.NODE_ENV === "test" ? "silent" : "info",
    });
    cachedHttpLogger = createHttpLogger(pinoInstance);
  }
  return cachedHttpLogger;
}

export function httpLogger(req: Request, res: Response, next: NextFunction): void {
  getDefaultHttpLogger()(req, res, next);
}
