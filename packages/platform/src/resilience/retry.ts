import { CircuitOpenError } from "./circuit-breaker.ts";

export interface RetryAttemptInfo {
  attempt: number;
  delayMs: number;
  error: unknown;
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  isRetryable?: (error: unknown) => boolean;
  onRetry?: (info: RetryAttemptInfo) => void;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 5_000;

const TRANSIENT_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
  "NetworkingError",
  "TimeoutError",
  "RequestTimeout",
  "InternalError",
  "ServiceUnavailable",
]);

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(reason !== undefined ? String(reason) : "Operation aborted");
  error.name = "AbortError";
  return error;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function asFiniteStatus(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Extracts an HTTP status code from common SDK, HTTP, and AppError shapes.
 */
export function extractStatusCode(error: unknown): number | undefined {
  const record = asRecord(error);
  if (!record) {
    return undefined;
  }

  const direct = asFiniteStatus(record.statusCode) ?? asFiniteStatus(record.status);
  if (direct !== undefined) {
    return direct;
  }

  const metadata = asRecord(record.$metadata);
  const awsStatus = asFiniteStatus(metadata?.httpStatusCode);
  if (awsStatus !== undefined) {
    return awsStatus;
  }

  const response = asRecord(record.response);
  return asFiniteStatus(response?.status);
}

function extractErrorCode(error: unknown): string | undefined {
  const record = asRecord(error);
  if (!record) {
    return undefined;
  }

  if (typeof record.code === "string") {
    return record.code;
  }

  const cause = asRecord(record.cause);
  return typeof cause?.code === "string" ? cause.code : undefined;
}

/**
 * Returns true for transient 5xx, network, and timeout errors.
 * Never retries 4xx client errors, 429 rate limits, AbortError, or CircuitOpenError.
 */
export function isTransientError(error: unknown): boolean {
  if (error instanceof CircuitOpenError) {
    return false;
  }

  if (error instanceof Error && error.name === "AbortError") {
    return false;
  }

  const statusCode = extractStatusCode(error);
  if (statusCode !== undefined) {
    if (statusCode >= 400 && statusCode < 500) {
      return false;
    }
    if (statusCode >= 500) {
      return true;
    }
  }

  if (error instanceof Error && error.name === "TimeoutError") {
    return true;
  }

  const code = extractErrorCode(error);
  if (code !== undefined && TRANSIENT_ERROR_CODES.has(code)) {
    return true;
  }

  if (error instanceof TypeError && error.message.toLowerCase().includes("fetch failed")) {
    return true;
  }

  return false;
}

/**
 * Default abort-aware sleep timer.
 */
export async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  const delayMs = Math.max(0, ms);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    await new Promise<void>((resolve, reject) => {
      if (signal) {
        onAbort = () => reject(createAbortError(signal.reason));
        signal.addEventListener("abort", onAbort, { once: true });
      }
      timer = setTimeout(resolve, delayMs);
    });
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (signal && onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

/**
 * Computes exponential backoff with full jitter: random() * min(maxDelayMs, baseDelayMs * 2^(attempt - 1)).
 */
export function computeFullJitterDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number,
): number {
  const exponent = Math.max(0, attempt - 1);
  const cap = Math.min(maxDelayMs, baseDelayMs * 2 ** exponent);
  const sample = Math.min(1, Math.max(0, random()));
  return Math.floor(sample * cap);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
}

interface NormalizedRetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  random: () => number;
  isRetryable: (error: unknown) => boolean;
  signal?: AbortSignal;
  onRetry?: (info: RetryAttemptInfo) => void;
}

function normalizeRetryConfig(options: RetryOptions): NormalizedRetryConfig {
  return {
    maxRetries: Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES),
    baseDelayMs: Math.max(0, options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS),
    maxDelayMs: Math.max(0, options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS),
    sleep: options.sleep ?? defaultSleep,
    random: options.random ?? Math.random,
    isRetryable: options.isRetryable ?? isTransientError,
    signal: options.signal,
    onRetry: options.onRetry,
  };
}

/**
 * Retries an async operation with exponential backoff and full jitter.
 */
export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const cfg = normalizeRetryConfig(options);

  for (let attempt = 1; ; attempt += 1) {
    throwIfAborted(cfg.signal);

    try {
      return await operation();
    } catch (error: unknown) {
      if (attempt > cfg.maxRetries || !cfg.isRetryable(error)) {
        throw error;
      }

      throwIfAborted(cfg.signal);
      const delayMs = computeFullJitterDelayMs(
        attempt,
        cfg.baseDelayMs,
        cfg.maxDelayMs,
        cfg.random,
      );
      cfg.onRetry?.({ attempt, delayMs, error });
      await cfg.sleep(delayMs, cfg.signal);
    }
  }
}
