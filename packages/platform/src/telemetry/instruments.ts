/**
 * OpenTelemetry RED / USE metric instruments for API HTTP traffic,
 * PostgreSQL pool utilization, and background worker execution.
 */

import type { Meter } from "@opentelemetry/api";

export const HTTP_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
export const WORKER_JOB_DURATION_BUCKETS = [0.5, 1, 2.5, 5, 10, 30, 60, 120, 180, 300];

const UUID_SEGMENT_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/;

/**
 * Normalize dynamic HTTP path segments (UUIDs, numeric IDs) into `:id`
 * placeholders to prevent unbounded metric label cardinality.
 */
export function normalizeHttpRoute(rawPath: string, matchedRoute?: string): string {
  const source = (matchedRoute && matchedRoute.length > 0 ? matchedRoute : rawPath)
    .split("?")[0]
    .trim();
  if (!source || source === "/") {
    return "/";
  }

  const segments = source
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      if (UUID_SEGMENT_PATTERN.test(segment) || NUMERIC_SEGMENT_PATTERN.test(segment)) {
        return ":id";
      }
      return segment;
    });

  return `/${segments.join("/")}`;
}

export interface HttpRequestMetricSample {
  method: string;
  route: string;
  statusCode: number;
  durationSeconds: number;
}

export interface HttpTelemetry {
  recordRequest(sample: HttpRequestMetricSample): void;
}

export function createHttpTelemetry(meter: Meter): HttpTelemetry {
  const requestsTotal = meter.createCounter("http_server_requests_total", {
    description: "Total number of HTTP requests processed.",
  });
  const requestDurationSeconds = meter.createHistogram("http_server_request_duration_seconds", {
    description: "HTTP request duration in seconds.",
    unit: "s",
    advice: {
      explicitBucketBoundaries: HTTP_DURATION_BUCKETS,
    },
  });

  return {
    recordRequest(sample: HttpRequestMetricSample): void {
      const attributes = {
        method: sample.method.toUpperCase(),
        route: sample.route,
        status_code: String(sample.statusCode),
      };
      requestsTotal.add(1, attributes);
      requestDurationSeconds.record(sample.durationSeconds, attributes);
    },
  };
}

export interface DbPoolStats {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  activeCount: number;
}

function readOptionalFiniteNumber(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  try {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Safely read optional pg.Pool utilization counters without importing `pg`
 * or throwing on mocked/minimal `Database` implementations.
 */
export function readDbPoolStats(db: unknown): DbPoolStats | null {
  if (!db || typeof db !== "object") {
    return null;
  }
  const record = db as Record<string, unknown>;
  const totalCount = readOptionalFiniteNumber(record, "totalCount");
  const idleCount = readOptionalFiniteNumber(record, "idleCount");
  const waitingCount = readOptionalFiniteNumber(record, "waitingCount");

  if (totalCount === undefined && idleCount === undefined && waitingCount === undefined) {
    return null;
  }

  const total = totalCount ?? 0;
  const idle = idleCount ?? 0;
  const waiting = waitingCount ?? 0;

  return {
    totalCount: total,
    idleCount: idle,
    waitingCount: waiting,
    activeCount: Math.max(0, total - idle),
  };
}

export function registerDbPoolTelemetry(meter: Meter, db: unknown): void {
  const totalGauge = meter.createObservableGauge("db_pool_connections_total", {
    description: "Total number of clients currently in the PostgreSQL pool.",
  });
  const idleGauge = meter.createObservableGauge("db_pool_connections_idle", {
    description: "Number of idle clients currently in the PostgreSQL pool.",
  });
  const activeGauge = meter.createObservableGauge("db_pool_connections_active", {
    description: "Number of active (checked-out) clients currently in the PostgreSQL pool.",
  });
  const waitingGauge = meter.createObservableGauge("db_pool_connections_waiting", {
    description: "Number of queued requests waiting for a client from the PostgreSQL pool.",
  });

  meter.addBatchObservableCallback(
    (result) => {
      const stats = readDbPoolStats(db);
      if (!stats) {
        return;
      }
      result.observe(totalGauge, stats.totalCount);
      result.observe(idleGauge, stats.idleCount);
      result.observe(activeGauge, stats.activeCount);
      result.observe(waitingGauge, stats.waitingCount);
    },
    [totalGauge, idleGauge, activeGauge, waitingGauge],
  );
}

export type WorkerJobOutcome =
  | "succeeded"
  | "failed"
  | "rate_limited_rpd"
  | "rate_limited_rpm"
  | "aborted"
  | "lease_lost";

export type WorkerDlqReason = "invalid_json" | "invalid_schema";

export interface WorkerRecoverySnapshot {
  requeuedExpiredLeases?: number;
  terminatedExhausted?: number;
  republishedOrphanedQueued?: number;
}

export interface WorkerMetricsRecorder {
  recordJobStarted(): void;
  recordJobFinished(outcome: WorkerJobOutcome, durationSeconds: number): void;
  recordDlqMessage(reason: WorkerDlqReason): void;
  recordRecoverySweep(result?: WorkerRecoverySnapshot): void;
  recordRecoveryError(): void;
}

export function createWorkerTelemetry(meter: Meter): WorkerMetricsRecorder {
  const jobsTotal = meter.createCounter("worker_jobs_total", {
    description: "Total number of background worker jobs processed by outcome.",
  });
  const jobDurationSeconds = meter.createHistogram("worker_job_duration_seconds", {
    description: "Background worker job execution duration in seconds.",
    unit: "s",
    advice: {
      explicitBucketBoundaries: WORKER_JOB_DURATION_BUCKETS,
    },
  });
  const activeJobs = meter.createUpDownCounter("worker_active_jobs", {
    description: "Number of background worker jobs currently in flight.",
  });
  const dlqMessagesTotal = meter.createCounter("worker_dlq_messages_total", {
    description: "Total number of malformed messages routed to the dead-letter queue.",
  });
  const recoverySweepsTotal = meter.createCounter("worker_recovery_sweeps_total", {
    description: "Total number of worker stale-lease and orphaned-job recovery sweeps.",
  });
  const requeuedStaleTotal = meter.createCounter("worker_recovery_requeued_stale_total", {
    description: "Total number of expired PROCESSING leases requeued by recovery sweeps.",
  });
  const terminatedTotal = meter.createCounter("worker_recovery_marked_terminal_total", {
    description: "Total number of exhausted leases marked FAILED_TERMINAL by recovery sweeps.",
  });
  const republishedOrphanedTotal = meter.createCounter(
    "worker_recovery_republished_orphaned_total",
    {
      description: "Total number of orphaned QUEUED jobs republished by recovery sweeps.",
    },
  );

  return {
    recordJobStarted(): void {
      activeJobs.add(1);
    },
    recordJobFinished(outcome: WorkerJobOutcome, durationSeconds: number): void {
      activeJobs.add(-1);
      jobsTotal.add(1, { outcome });
      jobDurationSeconds.record(durationSeconds, { outcome });
    },
    recordDlqMessage(reason: WorkerDlqReason): void {
      dlqMessagesTotal.add(1, { reason });
    },
    recordRecoverySweep(result?: WorkerRecoverySnapshot): void {
      recoverySweepsTotal.add(1, { outcome: "ok" });
      if (result?.requeuedExpiredLeases && result.requeuedExpiredLeases > 0) {
        requeuedStaleTotal.add(result.requeuedExpiredLeases);
      }
      if (result?.terminatedExhausted && result.terminatedExhausted > 0) {
        terminatedTotal.add(result.terminatedExhausted);
      }
      if (result?.republishedOrphanedQueued && result.republishedOrphanedQueued > 0) {
        republishedOrphanedTotal.add(result.republishedOrphanedQueued);
      }
    },
    recordRecoveryError(): void {
      recoverySweepsTotal.add(1, { outcome: "error" });
    },
  };
}
