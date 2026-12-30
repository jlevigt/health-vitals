import { AppError } from "../errors/index.ts";

export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitOpenErrorOptions {
  circuitName?: string;
  retryAfterMs?: number;
}

/**
 * Thrown when an operation is rejected because its circuit breaker is open.
 */
export class CircuitOpenError extends AppError {
  public readonly circuitName?: string;
  public readonly retryAfterMs: number;

  constructor(message?: string, options?: CircuitOpenErrorOptions) {
    const label = options?.circuitName ? ` (${options.circuitName})` : "";
    super(message ?? `Circuit breaker${label} is open`, 503);
    this.circuitName = options?.circuitName;
    this.retryAfterMs = Math.max(0, options?.retryAfterMs ?? 0);
  }
}

export interface CircuitStateChangeEvent {
  from: CircuitState;
  to: CircuitState;
  name?: string;
}

export interface CircuitBreakerOptions {
  name?: string;
  failureThreshold?: number;
  resetTimeoutMs?: number;
  halfOpenMaxProbes?: number;
  now?: () => number;
  isFailure?: (error: unknown) => boolean;
  onStateChange?: (event: CircuitStateChangeEvent) => void;
}

const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_RESET_TIMEOUT_MS = 30_000;
const DEFAULT_HALF_OPEN_MAX_PROBES = 1;

/**
 * Deterministic circuit breaker with closed, open, and half-open states.
 */
export class CircuitBreaker {
  private readonly name?: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly halfOpenMaxProbes: number;
  private readonly now: () => number;
  private readonly isFailure: (error: unknown) => boolean;
  private readonly onStateChange?: (event: CircuitStateChangeEvent) => void;

  private state: CircuitState = "closed";
  private failureCount = 0;
  private openedAt?: number;
  private halfOpenProbesInFlight = 0;

  constructor(options: CircuitBreakerOptions = {}) {
    this.name = options.name;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD);
    this.resetTimeoutMs = Math.max(0, options.resetTimeoutMs ?? DEFAULT_RESET_TIMEOUT_MS);
    this.halfOpenMaxProbes = Math.max(1, options.halfOpenMaxProbes ?? DEFAULT_HALF_OPEN_MAX_PROBES);
    this.now = options.now ?? (() => Date.now());
    this.isFailure = options.isFailure ?? (() => true);
    this.onStateChange = options.onStateChange;
  }

  public getState(): CircuitState {
    if (this.state === "open" && this.isResetElapsed()) {
      return "half-open";
    }
    return this.state;
  }

  public getFailureCount(): number {
    return this.failureCount;
  }

  public reset(): void {
    const previous = this.state;
    this.state = "closed";
    this.failureCount = 0;
    this.openedAt = undefined;
    this.halfOpenProbesInFlight = 0;
    if (previous !== "closed") {
      this.onStateChange?.({ from: previous, to: "closed", name: this.name });
    }
  }

  public async execute<T>(operation: () => Promise<T>): Promise<T> {
    const isHalfOpenProbe = this.beforeExecution();
    try {
      const result = await operation();
      this.recordSuccess(isHalfOpenProbe);
      return result;
    } catch (error: unknown) {
      this.recordFailure(error, isHalfOpenProbe);
      throw error;
    }
  }

  private isResetElapsed(): boolean {
    if (this.openedAt === undefined) {
      return true;
    }
    return this.now() - this.openedAt >= this.resetTimeoutMs;
  }

  private transition(to: CircuitState): void {
    if (this.state === to) {
      return;
    }
    const from = this.state;
    this.state = to;
    this.onStateChange?.({ from, to, name: this.name });
  }

  private beforeExecution(): boolean {
    if (this.state === "open") {
      if (!this.isResetElapsed()) {
        const elapsed = this.openedAt === undefined ? 0 : this.now() - this.openedAt;
        const retryAfterMs = Math.max(0, this.resetTimeoutMs - elapsed);
        throw new CircuitOpenError(undefined, { circuitName: this.name, retryAfterMs });
      }
      this.transition("half-open");
      this.halfOpenProbesInFlight = 0;
    }

    if (this.state === "half-open") {
      if (this.halfOpenProbesInFlight >= this.halfOpenMaxProbes) {
        throw new CircuitOpenError(undefined, {
          circuitName: this.name,
          retryAfterMs: this.resetTimeoutMs,
        });
      }
      this.halfOpenProbesInFlight += 1;
      return true;
    }

    return false;
  }

  private recordSuccess(isHalfOpenProbe: boolean): void {
    if (isHalfOpenProbe) {
      this.halfOpenProbesInFlight = Math.max(0, this.halfOpenProbesInFlight - 1);
      this.failureCount = 0;
      this.openedAt = undefined;
      this.transition("closed");
      return;
    }
    if (this.state === "closed") {
      this.failureCount = 0;
    }
  }

  private recordFailure(error: unknown, isHalfOpenProbe: boolean): void {
    if (!this.isFailure(error)) {
      if (isHalfOpenProbe) {
        this.halfOpenProbesInFlight = Math.max(0, this.halfOpenProbesInFlight - 1);
      }
      return;
    }

    if (isHalfOpenProbe) {
      this.halfOpenProbesInFlight = 0;
      this.openedAt = this.now();
      this.transition("open");
      return;
    }

    if (this.state === "closed") {
      this.failureCount += 1;
      if (this.failureCount >= this.failureThreshold) {
        this.openedAt = this.now();
        this.transition("open");
      }
    }
  }
}
