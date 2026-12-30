import { describe, expect, it, mock } from "bun:test";
import { AppError } from "../errors/index.ts";
import {
  CircuitBreaker,
  CircuitOpenError,
  type CircuitStateChangeEvent,
  computeFullJitterDelayMs,
  defaultSleep,
  extractStatusCode,
  isTransientError,
  retryWithBackoff,
} from "./index.ts";

describe("CircuitBreaker", () => {
  it("transitions closed -> open -> half-open -> closed using injectable clock", async () => {
    let nowMs = 1_000;
    const transitions: CircuitStateChangeEvent[] = [];

    const breaker = new CircuitBreaker({
      name: "upstream-api",
      failureThreshold: 2,
      resetTimeoutMs: 5_000,
      now: () => nowMs,
      onStateChange: (event) => transitions.push(event),
    });

    expect(breaker.getState()).toBe("closed");

    await expect(
      breaker.execute(async () => {
        throw new Error("boom 1");
      }),
    ).rejects.toThrow("boom 1");
    expect(breaker.getState()).toBe("closed");
    expect(breaker.getFailureCount()).toBe(1);

    await expect(
      breaker.execute(async () => {
        throw new Error("boom 2");
      }),
    ).rejects.toThrow("boom 2");
    expect(breaker.getState()).toBe("open");

    // Fails fast before resetTimeoutMs elapses
    nowMs = 3_500;
    const skippedOp = mock(async () => "nope");
    let caught: unknown;
    try {
      await breaker.execute(skippedOp);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CircuitOpenError);
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as CircuitOpenError).statusCode).toBe(503);
    expect((caught as CircuitOpenError).circuitName).toBe("upstream-api");
    expect((caught as CircuitOpenError).retryAfterMs).toBe(2_500);
    expect(skippedOp).not.toHaveBeenCalled();

    // Advances past resetTimeoutMs -> half-open probe succeeds -> closed
    nowMs = 6_000;
    expect(breaker.getState()).toBe("half-open");
    const result = await breaker.execute(async () => "recovered");
    expect(result).toBe("recovered");
    expect(breaker.getState()).toBe("closed");
    expect(breaker.getFailureCount()).toBe(0);

    expect(transitions).toEqual([
      { from: "closed", to: "open", name: "upstream-api" },
      { from: "open", to: "half-open", name: "upstream-api" },
      { from: "half-open", to: "closed", name: "upstream-api" },
    ]);
  });

  it("re-opens from half-open when probe fails and rejects concurrent probes", async () => {
    let nowMs = 0;
    let resolveProbe!: (value: string) => void;
    const breaker = new CircuitBreaker({
      name: "flaky",
      failureThreshold: 1,
      resetTimeoutMs: 1_000,
      now: () => nowMs,
    });

    await expect(
      breaker.execute(async () => {
        throw new Error("initial failure");
      }),
    ).rejects.toThrow("initial failure");
    expect(breaker.getState()).toBe("open");

    nowMs = 1_000;
    const probePromise = breaker.execute(
      () =>
        new Promise<string>((resolve) => {
          resolveProbe = resolve;
        }),
    );

    // Concurrent call while half-open probe is in flight must fail fast
    await expect(breaker.execute(async () => "concurrent")).rejects.toBeInstanceOf(
      CircuitOpenError,
    );

    resolveProbe("ok");
    expect(await probePromise).toBe("ok");
    expect(breaker.getState()).toBe("closed");

    // Re-open and verify failed probe immediately re-opens circuit
    await expect(
      breaker.execute(async () => {
        throw new Error("trip again");
      }),
    ).rejects.toThrow("trip again");
    expect(breaker.getState()).toBe("open");

    nowMs = 2_000;
    await expect(
      breaker.execute(async () => {
        throw new Error("probe failed");
      }),
    ).rejects.toThrow("probe failed");
    expect(breaker.getState()).toBe("open");
    // Must wait another full resetTimeoutMs
    nowMs = 2_500;
    await expect(breaker.execute(async () => "too soon")).rejects.toBeInstanceOf(CircuitOpenError);
  });

  it("ignores errors filtered out by isFailure", async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      isFailure: isTransientError,
    });

    const clientError = Object.assign(new Error("Bad request"), { statusCode: 400 });
    await expect(
      breaker.execute(async () => {
        throw clientError;
      }),
    ).rejects.toBe(clientError);
    expect(breaker.getState()).toBe("closed");
    expect(breaker.getFailureCount()).toBe(0);

    const rateLimitError = Object.assign(new Error("Too many requests"), { statusCode: 429 });
    await expect(
      breaker.execute(async () => {
        throw rateLimitError;
      }),
    ).rejects.toBe(rateLimitError);
    expect(breaker.getState()).toBe("closed");
    expect(breaker.getFailureCount()).toBe(0);
  });

  it("resets open state back to closed", async () => {
    const breaker = new CircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 60_000 });
    await expect(
      breaker.execute(async () => {
        throw new Error("fail");
      }),
    ).rejects.toThrow("fail");
    expect(breaker.getState()).toBe("open");

    breaker.reset();
    expect(breaker.getState()).toBe("closed");
    expect(await breaker.execute(async () => "healthy")).toBe("healthy");
  });
});

describe("retryWithBackoff & error classification", () => {
  it("computes deterministic full-jitter exponential backoff delays", () => {
    expect(computeFullJitterDelayMs(1, 200, 1_000, () => 0)).toBe(0);
    expect(computeFullJitterDelayMs(1, 200, 1_000, () => 0.5)).toBe(100);
    expect(computeFullJitterDelayMs(2, 200, 1_000, () => 0.5)).toBe(200);
    expect(computeFullJitterDelayMs(3, 200, 1_000, () => 0.75)).toBe(600);
    // Capped at maxDelayMs = 1_000 even at high attempts
    expect(computeFullJitterDelayMs(10, 200, 1_000, () => 1)).toBe(1_000);
  });

  it("retries transient errors with full-jitter backoff and succeeds", async () => {
    const delays: number[] = [];
    const retryEvents: number[] = [];
    let attempts = 0;

    const result = await retryWithBackoff(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw Object.assign(new Error("Service unavailable"), { statusCode: 503 });
        }
        return "done";
      },
      {
        maxRetries: 3,
        baseDelayMs: 100,
        maxDelayMs: 500,
        random: () => 0.5,
        sleep: async (ms) => {
          delays.push(ms);
        },
        onRetry: (info) => retryEvents.push(info.attempt),
      },
    );

    expect(result).toBe("done");
    expect(attempts).toBe(3);
    // attempt 1: floor(0.5 * 100) = 50, attempt 2: floor(0.5 * 200) = 100
    expect(delays).toEqual([50, 100]);
    expect(retryEvents).toEqual([1, 2]);
  });

  it("stops after maxRetries and throws the last error", async () => {
    const delays: number[] = [];
    let attempts = 0;

    await expect(
      retryWithBackoff(
        async () => {
          attempts += 1;
          throw Object.assign(new Error(`fail ${attempts}`), { statusCode: 502 });
        },
        {
          maxRetries: 2,
          baseDelayMs: 100,
          maxDelayMs: 1_000,
          random: () => 1,
          sleep: async (ms) => {
            delays.push(ms);
          },
        },
      ),
    ).rejects.toThrow("fail 3");

    expect(attempts).toBe(3);
    expect(delays).toEqual([100, 200]);
  });

  it("never retries 4xx, 429, AbortError, or CircuitOpenError", async () => {
    const sleep = mock(async () => {});
    const nonRetryableErrors = [
      Object.assign(new Error("Bad Request"), { statusCode: 400 }),
      Object.assign(new Error("Unauthorized"), { status: 401 }),
      Object.assign(new Error("Forbidden"), { statusCode: 403 }),
      Object.assign(new Error("Not Found"), { $metadata: { httpStatusCode: 404 } }),
      Object.assign(new Error("Rate limited"), { statusCode: 429 }),
      Object.assign(new Error("Rate limited"), { status: 429 }),
      Object.assign(new Error("Aborted"), { name: "AbortError" }),
      new CircuitOpenError("circuit open"),
    ];

    for (const err of nonRetryableErrors) {
      let attempts = 0;
      await expect(
        retryWithBackoff(
          async () => {
            attempts += 1;
            throw err;
          },
          { maxRetries: 3, sleep },
        ),
      ).rejects.toBe(err);
      expect(attempts).toBe(1);
    }

    expect(sleep).not.toHaveBeenCalled();
  });

  it("aborts immediately before execution and during sleep", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const op = mock(async () => "never");

    await expect(retryWithBackoff(op, { signal: preAborted.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(op).not.toHaveBeenCalled();

    const controller = new AbortController();
    let attempts = 0;
    const promise = retryWithBackoff(
      async () => {
        attempts += 1;
        throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
      },
      {
        maxRetries: 3,
        baseDelayMs: 5_000,
        maxDelayMs: 5_000,
        random: () => 1,
        signal: controller.signal,
        sleep: defaultSleep,
      },
    );

    setTimeout(() => controller.abort(), 10);
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(attempts).toBe(1);
  });

  it("extracts status codes and classifies transient network/timeout errors", () => {
    expect(extractStatusCode({ statusCode: 503 })).toBe(503);
    expect(extractStatusCode({ status: 429 })).toBe(429);
    expect(extractStatusCode({ $metadata: { httpStatusCode: 500 } })).toBe(500);
    expect(extractStatusCode({ response: { status: 504 } })).toBe(504);
    expect(extractStatusCode("nope")).toBeUndefined();

    expect(isTransientError({ statusCode: 500 })).toBe(true);
    expect(isTransientError({ $metadata: { httpStatusCode: 503 } })).toBe(true);
    expect(isTransientError({ code: "ECONNRESET" })).toBe(true);
    expect(isTransientError({ cause: { code: "ECONNREFUSED" } })).toBe(true);
    expect(isTransientError(Object.assign(new Error("timed out"), { name: "TimeoutError" }))).toBe(
      true,
    );
    expect(isTransientError(new TypeError("fetch failed"))).toBe(true);
    expect(isTransientError({ statusCode: 429, code: "ServiceUnavailable" })).toBe(false);
    expect(isTransientError(new Error("generic bug"))).toBe(false);
  });
});
