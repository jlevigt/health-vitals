/**
 * Worker Runtime
 *
 * Pure dependency-injected consumer loop implementing:
 * - Zod payload validation (FileProcessJobPayloadSchema)
 * - Cooperative graceful shutdown (channel.cancel + drain + AbortSignal)
 * - Fail-fast exit on unexpected AMQP disconnects (preventing zombie consumers)
 * - Periodic stale-lease & orphaned-job crash recovery sweep
 */

import { type FileProcessJobPayload, FileProcessJobPayloadSchema } from "@health-vitals/contracts";
import {
  type ConsumeMessage,
  type Database,
  type DeadLetterEnvelope,
  type LLMProvider,
  type Logger,
  publishToDeadLetter,
  type QueueChannel,
  type QueueConnection,
  Queues,
  type StorageClient,
} from "@health-vitals/platform";
import {
  getTracer,
  SpanKind,
  type Tracer,
  type WorkerDlqReason,
  type WorkerJobOutcome,
  type WorkerMetricsRecorder,
  withExtractedTraceparent,
  withSpan,
} from "@health-vitals/platform/telemetry";
import { processFileJob } from "./consumers/ai-extraction/handler.ts";
import {
  JobAbortedError,
  LeaseLostError,
  RateLimitError,
} from "./consumers/ai-extraction/llm-processor.ts";
import { type RecoveryResult, recoverStaleAndOrphanedJobs } from "./recovery.ts";

const PREFETCH_COUNT = 1; // Process one job at a time for rate limiting
export const DEFAULT_DRAIN_TIMEOUT_MS = 45_000;
export const DEFAULT_ABORT_GRACE_MS = 8_000;
export const DEFAULT_RPM_BACKOFF_FALLBACK_MS = 60_000;
const RECOVERY_INTERVAL_MS = 120_000;
const DEFAULT_MAX_RECOVERY_ERROR_RETRIES = 3;
const RPD_ROLLOVER_BUFFER_MS = 5_000;

export function getMsUntilNextUtcDay(
  nowMs = Date.now(),
  minDelayMs = RECOVERY_INTERVAL_MS,
): number {
  const now = new Date(nowMs);
  const nextUtcMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  return Math.max(minDelayMs, nextUtcMidnight - nowMs + RPD_ROLLOVER_BUFFER_MS);
}

export function getRssMb(): number {
  return Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
}

export interface WorkerRuntimeDeps {
  db: Database;
  queue: QueueConnection;
  storage: StorageClient;
  logger: Logger;
  llmProvider: LLMProvider;
  uploadsBucket: string;
  processJob?: (
    payload: FileProcessJobPayload,
    ctx: {
      db: Database;
      storage: StorageClient;
      logger: Logger;
      llmProvider: LLMProvider;
      uploadsBucket: string;
      signal: AbortSignal;
      onActiveLeaseSkipped?: () => void;
    },
  ) => Promise<void>;
  runRecovery?: () => Promise<RecoveryResult | undefined>;
  onShutdownResources: () => Promise<void>;
  onExit: (code: number) => void;
  drainTimeoutMs?: number;
  abortGraceMs?: number;
  recoveryIntervalMs?: number;
  rpdRetryDelayMs?: number;
  rpmBackoffFallbackMs?: number;
  maxRecoveryErrorRetries?: number;
  metrics?: WorkerMetricsRecorder;
  tracer?: Tracer;
}

export interface WorkerRuntime {
  consumerTag: string;
  shutdown(signal: string): Promise<number>;
}

interface ActiveJob {
  fileId: string;
  abortController: AbortController;
  promise: Promise<void>;
  isBackingOff: boolean;
}

async function sleepWithAbort(ms: number, signal: AbortSignal): Promise<"completed" | "aborted"> {
  if (signal.aborted) {
    return "aborted";
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    return await new Promise<"completed" | "aborted">((resolve) => {
      onAbort = () => resolve("aborted");
      signal.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(() => resolve("completed"), Math.max(0, ms));
    });
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

async function waitWithTimeout(promise: Promise<void>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const settled = await Promise.race([
      promise.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return settled;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function extractCorrelationId(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || !("correlation_id" in value)) {
    return undefined;
  }
  const candidate = (value as { correlation_id?: unknown }).correlation_id;
  return typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
}

async function routeToDeadLetter(
  channel: QueueChannel,
  logger: Logger,
  envelope: DeadLetterEnvelope & { reason: WorkerDlqReason },
  metrics?: WorkerMetricsRecorder,
): Promise<void> {
  try {
    await publishToDeadLetter(channel, Queues.FILE_PROCESSING_DLQ, envelope);
    metrics?.recordDlqMessage(envelope.reason);
  } catch (dlqError: unknown) {
    logger.error("Failed to publish malformed message to dead-letter queue", {
      dlqQueue: Queues.FILE_PROCESSING_DLQ,
      originalQueue: envelope.original_queue,
      reason: envelope.reason,
      correlationId: envelope.correlation_id,
      error: dlqError instanceof Error ? dlqError.message : String(dlqError),
    });
  }
}

export async function startWorkerRuntime(deps: WorkerRuntimeDeps): Promise<WorkerRuntime> {
  const {
    db: database,
    queue,
    storage: storageClient,
    logger: log,
    llmProvider: llm,
    uploadsBucket: bucket,
    onShutdownResources,
    onExit,
    metrics,
    tracer,
  } = deps;

  const jobTracer = tracer ?? getTracer("health-vitals-worker");

  const jobProcessor = deps.processJob ?? processFileJob;
  const drainTimeoutMs = deps.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
  const abortGraceMs = deps.abortGraceMs ?? DEFAULT_ABORT_GRACE_MS;
  const recoveryIntervalMs = deps.recoveryIntervalMs ?? RECOVERY_INTERVAL_MS;
  const rpmBackoffFallbackMs = deps.rpmBackoffFallbackMs ?? DEFAULT_RPM_BACKOFF_FALLBACK_MS;
  const maxRecoveryErrorRetries =
    deps.maxRecoveryErrorRetries ?? DEFAULT_MAX_RECOVERY_ERROR_RETRIES;
  const channel = queue.channel;

  let isShuttingDown = false;
  let activeJob: ActiveJob | null = null;
  let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  let scheduledRecoveryAt = 0;
  let recoveryErrorCount = 0;
  let recoveryInFlight = false;

  await channel.assertQueue(Queues.FILE_PROCESSING, { durable: true });
  await channel.prefetch(PREFETCH_COUNT);

  const clearRecoveryTimer = () => {
    if (recoveryTimer) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
      scheduledRecoveryAt = 0;
    }
  };

  const scheduleRecoverySweep = (delayMs: number = recoveryIntervalMs) => {
    if (isShuttingDown || delayMs <= 0) {
      return;
    }

    const targetAt = Date.now() + delayMs;
    if (recoveryTimer && scheduledRecoveryAt <= targetAt) {
      return;
    }

    clearRecoveryTimer();
    scheduledRecoveryAt = targetAt;
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      scheduledRecoveryAt = 0;
      void runRecoverySweep();
    }, delayMs);
    recoveryTimer.unref();
  };

  const handleSweepError = (error: unknown) => {
    recoveryErrorCount++;
    metrics?.recordRecoveryError();
    log.warn("Stale/orphaned job recovery sweep failed", {
      attempt: recoveryErrorCount,
      message: error instanceof Error ? error.message : String(error),
    });

    if (recoveryErrorCount <= maxRecoveryErrorRetries && recoveryIntervalMs > 0) {
      scheduleRecoverySweep(recoveryIntervalMs * 2 ** (recoveryErrorCount - 1));
    }
  };

  const runRecoverySweep = async () => {
    if (isShuttingDown || recoveryInFlight) {
      return;
    }
    recoveryInFlight = true;
    try {
      const result = deps.runRecovery
        ? await deps.runRecovery()
        : await recoverStaleAndOrphanedJobs(database, channel, log);
      recoveryErrorCount = 0;
      metrics?.recordRecoverySweep(result);

      if (result?.hasRemainingPendingWork) {
        scheduleRecoverySweep(recoveryIntervalMs);
      }
    } catch (error: unknown) {
      handleSweepError(error);
    } finally {
      recoveryInFlight = false;
    }
  };

  const handleRateLimitError = async (
    error: RateLimitError,
    fileId: string,
    msg: ConsumeMessage,
    durationMs: number,
    currentJob: ActiveJob,
    jobLogger: Logger,
  ): Promise<void> => {
    if (error.window === "rpd") {
      const retryDelayMs =
        deps.rpdRetryDelayMs ?? getMsUntilNextUtcDay(Date.now(), recoveryIntervalMs);
      jobLogger.warn("Job deferred due to rate limit; scheduling demand-driven recovery sweep", {
        fileId,
        window: error.window,
        retryDelayMs,
        durationMs,
      });
      channel.nack(msg, false, false);
      scheduleRecoverySweep(retryDelayMs);
      return;
    }

    const delayMs = error.retryAfterMs ?? rpmBackoffFallbackMs;
    if (isShuttingDown || currentJob.abortController.signal.aborted) {
      jobLogger.warn(
        "Rate limit backoff skipped during graceful shutdown; leaving message unacked",
        {
          fileId,
          window: error.window,
          retryAfterMs: delayMs,
          durationMs,
        },
      );
      return;
    }

    jobLogger.warn(
      "Rate limit window reached; pausing consumption cooperatively before requeuing",
      {
        fileId,
        window: error.window,
        retryAfterMs: delayMs,
        durationMs,
      },
    );

    currentJob.isBackingOff = true;
    const sleepOutcome = await sleepWithAbort(delayMs, currentJob.abortController.signal);
    if (sleepOutcome === "aborted" || isShuttingDown) {
      jobLogger.warn(
        "Rate limit backoff aborted during graceful shutdown; leaving message unacked",
        {
          fileId,
          window: error.window,
          retryAfterMs: delayMs,
          durationMs,
        },
      );
      return;
    }

    channel.nack(msg, false, true);
  };

  const handleJobError = async (
    error: unknown,
    fileId: string,
    msg: ConsumeMessage,
    durationMs: number,
    currentJob: ActiveJob,
    jobLogger: Logger,
  ): Promise<WorkerJobOutcome> => {
    if (error instanceof JobAbortedError) {
      // Leave unacked so RabbitMQ redelivers after shutdown; lease recovery
      // guarantees safe resumption once this worker exits.
      jobLogger.warn("Job aborted during graceful shutdown; leaving message unacked", {
        fileId,
        durationMs,
      });
      return "aborted";
    }

    if (error instanceof LeaseLostError) {
      jobLogger.warn("Job lease lost to another attempt; acking superseded delivery", {
        fileId,
        durationMs,
      });
      channel.ack(msg);
      return "lease_lost";
    }

    if (error instanceof RateLimitError) {
      await handleRateLimitError(error, fileId, msg, durationMs, currentJob, jobLogger);
      return error.window === "rpd" ? "rate_limited_rpd" : "rate_limited_rpm";
    }

    jobLogger.error("Job failed", {
      fileId,
      error,
      durationMs,
      rssMb: getRssMb(),
    });
    channel.nack(msg, false, false);
    scheduleRecoverySweep(recoveryIntervalMs);
    return "failed";
  };

  const handleMessage = async (msg: ConsumeMessage | null): Promise<void> => {
    if (!msg) {
      return;
    }

    const rawBody = msg.content.toString("utf8");
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawBody);
    } catch (parseError: unknown) {
      log.error("Failed to parse job JSON payload", { error: parseError });
      await routeToDeadLetter(
        channel,
        log,
        {
          original_queue: Queues.FILE_PROCESSING,
          reason: "invalid_json",
          failed_at: new Date().toISOString(),
          raw_body: rawBody,
        },
        metrics,
      );
      channel.nack(msg, false, false);
      return;
    }

    const parsed = FileProcessJobPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      const correlationId = extractCorrelationId(rawJson);
      log.error("Invalid job payload schema; rejecting message", { issues });
      await routeToDeadLetter(
        channel,
        log,
        {
          original_queue: Queues.FILE_PROCESSING,
          reason: "invalid_schema",
          failed_at: new Date().toISOString(),
          issues,
          raw_body: rawBody,
          ...(correlationId ? { correlation_id: correlationId } : {}),
        },
        metrics,
      );
      channel.nack(msg, false, false);
      return;
    }

    const payload = parsed.data;
    const startTime = Date.now();
    const abortController = new AbortController();
    const jobLogger = payload.correlation_id
      ? log.child({ correlationId: payload.correlation_id })
      : log;

    jobLogger.info("Processing job", { fileId: payload.file_id, rssMb: getRssMb() });

    const currentJob: ActiveJob = {
      fileId: payload.file_id,
      abortController,
      promise: Promise.resolve(),
      isBackingOff: false,
    };
    activeJob = currentJob;

    const jobPromise = (async () => {
      metrics?.recordJobStarted();
      let outcome: WorkerJobOutcome = "failed";
      try {
        await withExtractedTraceparent(payload.traceparent, () =>
          withSpan(
            jobTracer,
            "rabbitmq.consume file_processing",
            async () => {
              await jobProcessor(payload, {
                db: database,
                storage: storageClient,
                // processFileJob binds correlationId itself to avoid duplicate Pino chindings;
                // custom injected processJob implementations receive the pre-bound jobLogger.
                logger: deps.processJob ? jobLogger : log,
                llmProvider: llm,
                uploadsBucket: bucket,
                signal: abortController.signal,
                onActiveLeaseSkipped: () => scheduleRecoverySweep(recoveryIntervalMs),
              });
            },
            {
              kind: SpanKind.CONSUMER,
              attributes: {
                "messaging.system": "rabbitmq",
                "messaging.destination.name": Queues.FILE_PROCESSING,
                "file.id": payload.file_id,
                ...(payload.correlation_id ? { "correlation.id": payload.correlation_id } : {}),
              },
            },
          ),
        );

        jobLogger.info("Job completed successfully", {
          fileId: payload.file_id,
          durationMs: Date.now() - startTime,
          rssMb: getRssMb(),
        });
        channel.ack(msg);
        outcome = "succeeded";
      } catch (error: unknown) {
        outcome = await handleJobError(
          error,
          payload.file_id,
          msg,
          Date.now() - startTime,
          currentJob,
          jobLogger,
        );
      } finally {
        metrics?.recordJobFinished(outcome, Math.max(0, (Date.now() - startTime) / 1000));
        if (activeJob === currentJob) {
          activeJob = null;
        }
      }
    })();

    currentJob.promise = jobPromise;

    await jobPromise;
  };

  const { consumerTag } = await channel.consume(Queues.FILE_PROCESSING, (msg) => {
    void handleMessage(msg);
  });

  // Detect unexpected broker disconnects so Fly restarts the Machine rather than
  // letting the event loop drain silently with exit code 0.
  queue.onClose((reason) => {
    if (isShuttingDown) {
      return;
    }
    log.error("RabbitMQ connection closed unexpectedly; exiting so supervisor restarts worker", {
      reason: reason instanceof Error ? reason.message : String(reason ?? "unknown"),
    });
    clearRecoveryTimer();
    onExit(1);
  });

  // Run initial recovery sweep on startup; follow-up sweeps are scheduled on demand only
  await runRecoverySweep();

  const drainActiveJob = async (): Promise<number> => {
    if (!activeJob) {
      return 0;
    }

    if (activeJob.isBackingOff) {
      activeJob.abortController.abort();
      const abortedCleanly = await waitWithTimeout(activeJob.promise, abortGraceMs);
      return abortedCleanly ? 0 : 1;
    }

    const drained = await waitWithTimeout(activeJob.promise, drainTimeoutMs);
    if (drained || !activeJob) {
      return 0;
    }

    log.warn("In-flight job exceeded drain window; triggering cooperative AbortSignal", {
      fileId: activeJob.fileId,
      drainTimeoutMs,
    });
    activeJob.abortController.abort();

    const abortedCleanly = await waitWithTimeout(activeJob.promise, abortGraceMs);
    if (abortedCleanly) {
      return 0;
    }

    // NEVER mutate files.status while the handler promise is still running;
    // exit non-zero and let lease expiration recover safely after death.
    log.error(
      "In-flight job did not settle after AbortSignal; exiting non-zero for lease recovery",
      {
        fileId: activeJob.fileId,
        abortGraceMs,
      },
    );
    return 1;
  };

  const gracefulShutdown = async (signal: string): Promise<number> => {
    if (isShuttingDown) {
      log.warn("Duplicate shutdown signal received; ignoring", { signal });
      return 0;
    }

    isShuttingDown = true;
    const startedAt = Date.now();
    log.info("Worker graceful shutdown initiated", {
      signal,
      hasActiveJob: activeJob !== null,
      activeFileId: activeJob?.fileId,
      rssMb: getRssMb(),
    });

    clearRecoveryTimer();

    if (activeJob?.isBackingOff) {
      activeJob.abortController.abort();
    }

    try {
      await channel.cancel(consumerTag);
    } catch (error: unknown) {
      log.warn("Failed to cancel RabbitMQ consumer during shutdown", {
        consumerTag,
        message: error instanceof Error ? error.message : String(error),
      });
    }

    let exitCode = await drainActiveJob();

    try {
      await onShutdownResources();
    } catch (error: unknown) {
      log.error("Error releasing worker resources during shutdown", { error });
      exitCode = 1;
    }

    log.info("Worker shutdown finished", {
      signal,
      exitCode,
      durationMs: Date.now() - startedAt,
    });
    onExit(exitCode);
    return exitCode;
  };

  return {
    consumerTag,
    shutdown: gracefulShutdown,
  };
}
