import {
  CircuitBreaker,
  type CircuitBreakerOptions,
  CircuitOpenError,
  type CircuitOpenErrorOptions,
  type CircuitState,
  type CircuitStateChangeEvent,
} from "./circuit-breaker.ts";
import {
  computeFullJitterDelayMs,
  defaultSleep,
  extractStatusCode,
  isTransientError,
  type RetryAttemptInfo,
  type RetryOptions,
  retryWithBackoff,
} from "./retry.ts";

export interface ResilienceConfig {
  retry?: Omit<RetryOptions, "signal">;
  circuitBreaker?: CircuitBreaker | CircuitBreakerOptions;
}

export function resolveCircuitBreaker(
  input?: CircuitBreaker | CircuitBreakerOptions,
  defaults: CircuitBreakerOptions = {},
): CircuitBreaker {
  if (input instanceof CircuitBreaker) {
    return input;
  }
  return new CircuitBreaker({ ...defaults, ...input });
}

export interface ExecuteWithResilienceOptions {
  circuitBreaker: CircuitBreaker;
  retry?: Omit<RetryOptions, "signal">;
  signal?: AbortSignal;
}

export async function executeWithResilience<T>(
  operation: () => Promise<T>,
  options: ExecuteWithResilienceOptions,
): Promise<T> {
  return options.circuitBreaker.execute(() =>
    retryWithBackoff(operation, { ...options.retry, signal: options.signal }),
  );
}

export {
  CircuitBreaker,
  type CircuitBreakerOptions,
  CircuitOpenError,
  type CircuitOpenErrorOptions,
  type CircuitState,
  type CircuitStateChangeEvent,
  computeFullJitterDelayMs,
  defaultSleep,
  extractStatusCode,
  isTransientError,
  type RetryAttemptInfo,
  type RetryOptions,
  retryWithBackoff,
};
