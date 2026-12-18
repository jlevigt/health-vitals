import type { Logger } from "@health-vitals/platform";
import type { RequestHandler } from "express";

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  logger: Logger;
  enabled?: boolean;
  maxTrackedKeys?: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_TRACKED_KEYS = 10_000;

/**
 * Zero-dependency, memory-bounded in-memory fixed-window rate limiter.
 *
 * Designed for single-instance Express deployments (e.g. Fly.io 256 MB VM):
 * caps the number of tracked IP keys so IP-spoofing floods cannot cause OOM.
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const {
    windowMs,
    maxRequests,
    keyPrefix,
    logger,
    enabled = true,
    maxTrackedKeys = DEFAULT_MAX_TRACKED_KEYS,
  } = options;

  if (!enabled) {
    return (_req, _res, next) => {
      next();
    };
  }

  const entries = new Map<string, RateLimitEntry>();

  const evictIfNeeded = (now: number): void => {
    if (entries.size < maxTrackedKeys) {
      return;
    }

    // First prune all expired windows
    for (const [trackedKey, trackedEntry] of entries) {
      if (trackedEntry.resetAt <= now) {
        entries.delete(trackedKey);
      }
    }

    // If still at capacity, evict oldest entries (Map insertion order)
    while (entries.size >= maxTrackedKeys) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      entries.delete(oldestKey);
    }
  };

  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const key = `${keyPrefix}:${ip}`;

    const existing = entries.get(key);
    let entry: RateLimitEntry;

    if (!existing || existing.resetAt <= now) {
      if (existing) {
        entries.delete(key);
      }
      evictIfNeeded(now);
      entry = {
        count: 1,
        resetAt: now + windowMs,
      };
      entries.set(key, entry);
    } else {
      existing.count += 1;
      entry = existing;
    }

    const remaining = Math.max(0, maxRequests - entry.count);
    const resetEpochSeconds = Math.ceil(entry.resetAt / 1000);

    res.setHeader("X-RateLimit-Limit", String(maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(resetEpochSeconds));

    if (entry.count > maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));

      logger.warn("Auth rate limit exceeded", {
        keyPrefix,
        ip,
        path: req.originalUrl,
        limit: maxRequests,
        windowMs,
        retryAfterSeconds,
      });

      res.status(429).json({
        message: "Too many requests, please try again later.",
      });
      return;
    }

    next();
  };
}
