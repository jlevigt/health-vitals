/**
 * Pre-configured RED/USE metric sets for API HTTP traffic, PostgreSQL pool
 * utilization, and background worker execution.
 */

import type { MetricsRegistry } from "./registry.ts";

export const HTTP_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
export const WORKER_JOB_DURATION_BUCKETS = [0.5, 1, 2.5, 5, 10, 30, 60, 120, 180, 300];

export interface HttpRequestMetricSample {
  method: string;
  route: string;
  statusCode: number;
  durationSeconds: number;
}

export interface HttpMetrics {
  recordRequest(sample: HttpRequestMetricSample): void;
}

export function createHttpMetrics(registry: MetricsRegistry): HttpMetrics {
  const requestsTotal = registry.createCounter({
    name: "http_requests_total",
    help: "Total number of HTTP requests processed.",
    labelNames: ["method", "route", "status_code"],
  });

  const requestDurationSeconds = registry.createHistogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds.",
    labelNames: ["method", "route", "status_code"],
    buckets: HTTP_DURATION_BUCKETS,
  });

  return {
    recordRequest(sample: HttpRequestMetricSample): void {
      const labels = {
        method: sample.method.toUpperCase(),
        route: sample.route,
        status_code: String(sample.statusCode),
      };
      requestsTotal.inc(labels);
      requestDurationSeconds.observe(sample.durationSeconds, labels);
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

export function registerDbPoolMetrics(registry: MetricsRegistry, db: unknown): void {
  const totalGauge = registry.createGauge({
    name: "db_pool_connections_total",
    help: "Total number of clients currently in the PostgreSQL pool.",
  });
  const idleGauge = registry.createGauge({
    name: "db_pool_connections_idle",
    help: "Number of idle clients currently in the PostgreSQL pool.",
  });
  const activeGauge = registry.createGauge({
    name: "db_pool_connections_active",
    help: "Number of active (checked-out) clients currently in the PostgreSQL pool.",
  });
  const waitingGauge = registry.createGauge({
    name: "db_pool_connections_waiting",
    help: "Number of queued requests waiting for a client from the PostgreSQL pool.",
  });

  registry.registerCollector(() => {
    const stats = readDbPoolStats(db);
    if (!stats) {
      return;
    }
    totalGauge.set(stats.totalCount);
    idleGauge.set(stats.idleCount);
    activeGauge.set(stats.activeCount);
    waitingGauge.set(stats.waitingCount);
  });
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

export function createWorkerMetrics(registry: MetricsRegistry): WorkerMetricsRecorder {
  const jobsTotal = registry.createCounter({
    name: "worker_jobs_total",
    help: "Total number of background worker jobs processed by outcome.",
    labelNames: ["outcome"],
  });
  const jobDurationSeconds = registry.createHistogram({
    name: "worker_job_duration_seconds",
    help: "Background worker job execution duration in seconds.",
    labelNames: ["outcome"],
    buckets: WORKER_JOB_DURATION_BUCKETS,
  });
  const activeJobs = registry.createGauge({
    name: "worker_active_jobs",
    help: "Number of background worker jobs currently in flight.",
  });
  const dlqMessagesTotal = registry.createCounter({
    name: "worker_dlq_messages_total",
    help: "Total number of malformed messages routed to the dead-letter queue.",
    labelNames: ["reason"],
  });
  const recoverySweepsTotal = registry.createCounter({
    name: "worker_recovery_sweeps_total",
    help: "Total number of worker stale-lease and orphaned-job recovery sweeps.",
    labelNames: ["outcome"],
  });
  const requeuedStaleTotal = registry.createCounter({
    name: "worker_recovery_requeued_stale_total",
    help: "Total number of expired PROCESSING leases requeued by recovery sweeps.",
  });
  const terminatedTotal = registry.createCounter({
    name: "worker_recovery_marked_terminal_total",
    help: "Total number of exhausted leases marked FAILED_TERMINAL by recovery sweeps.",
  });
  const republishedOrphanedTotal = registry.createCounter({
    name: "worker_recovery_republished_orphaned_total",
    help: "Total number of orphaned QUEUED jobs republished by recovery sweeps.",
  });

  return {
    recordJobStarted(): void {
      activeJobs.inc();
    },
    recordJobFinished(outcome: WorkerJobOutcome, durationSeconds: number): void {
      activeJobs.dec();
      jobsTotal.inc({ outcome });
      jobDurationSeconds.observe(durationSeconds, { outcome });
    },
    recordDlqMessage(reason: WorkerDlqReason): void {
      dlqMessagesTotal.inc({ reason });
    },
    recordRecoverySweep(result?: WorkerRecoverySnapshot): void {
      recoverySweepsTotal.inc({ outcome: "ok" });
      if (result?.requeuedExpiredLeases && result.requeuedExpiredLeases > 0) {
        requeuedStaleTotal.inc({}, result.requeuedExpiredLeases);
      }
      if (result?.terminatedExhausted && result.terminatedExhausted > 0) {
        terminatedTotal.inc({}, result.terminatedExhausted);
      }
      if (result?.republishedOrphanedQueued && result.republishedOrphanedQueued > 0) {
        republishedOrphanedTotal.inc({}, result.republishedOrphanedQueued);
      }
    },
    recordRecoveryError(): void {
      recoverySweepsTotal.inc({ outcome: "error" });
    },
  };
}
