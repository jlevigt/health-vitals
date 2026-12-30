import { createHash, timingSafeEqual } from "node:crypto";
import { type MetricsRegistry, PROMETHEUS_CONTENT_TYPE } from "@health-vitals/platform/metrics";
import type { Request, Response } from "express";

export interface MetricsControllerDeps {
  registry: MetricsRegistry;
  getToken: () => string | undefined;
}

function extractBearerToken(authorizationHeader: string | string[] | undefined): string | null {
  if (typeof authorizationHeader !== "string") {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match?.[1] ?? null;
}

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Constant-time Bearer token comparison using fixed-length SHA-256 digests so
 * neither token bytes nor token length leak via timing differences.
 */
export function isAuthorizedBearerToken(
  authorizationHeader: string | string[] | undefined,
  expectedToken: string,
): boolean {
  const providedToken = extractBearerToken(authorizationHeader);
  if (!providedToken) {
    return false;
  }
  const providedDigest = sha256Digest(providedToken);
  const expectedDigest = sha256Digest(expectedToken);
  return (
    providedDigest.length === expectedDigest.length &&
    timingSafeEqual(providedDigest, expectedDigest)
  );
}

export class MetricsController {
  constructor(private readonly deps: MetricsControllerDeps) {}

  handle = (req: Request, res: Response): void => {
    const configuredToken = this.deps.getToken()?.trim();
    if (!configuredToken) {
      res.status(404).json({ message: "Not found" });
      return;
    }

    if (!isAuthorizedBearerToken(req.headers.authorization, configuredToken)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    res.setHeader("Content-Type", PROMETHEUS_CONTENT_TYPE);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(this.deps.registry.collect());
  };
}
