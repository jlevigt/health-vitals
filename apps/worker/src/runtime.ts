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
  type LLMProvider,
  type Logger,
  type QueueConnection,
  Queues,
  type StorageClient,
} from "@health-vitals/platform";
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
  maxRecoveryErrorRetries?: number;
}

export interface WorkerRuntime {
  consumerTag: string;
  shutdown(signal: string): Promise<number>;
}

interface ActiveJob {
  fileId: string;
  abortController: AbortController;
  promise: Promise<void>;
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
  } = deps;

  const jobProcessor = deps.processJob ?? processFileJob;
  const drainTimeoutMs = deps.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
  const abortGraceMs = deps.abortGraceMs ?? DEFAULT_ABORT_GRACE_MS;
  const recoveryIntervalMs = deps.recoveryIntervalMs ?? RECOVERY_INTERVAL_MS;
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

      if (result?.hasRemainingPendingWork) {
        scheduleRecoverySweep(recoveryIntervalMs);
      }
    } catch (error: unknown) {
      handleSweepError(error);
    } finally {
      recoveryInFlight = false;
    }
  };

  const handleJobError = (
    error: unknown,
    fileId: string,
    msg: ConsumeMessage,
    durationMs: number,
  ) => {
    if (error instanceof JobAbortedError) {
      // Leave unacked so RabbitMQ redelivers after shutdown; lease recovery
      // guarantees safe resumption once this worker exits.
      log.warn("Job aborted during graceful shutdown; leaving message unacked", {
        fileId,
        durationMs,
      });
      return;
    }

    if (error instanceof LeaseLostError) {
      log.warn("Job lease lost to another attempt; acking superseded delivery", {
        fileId,
        durationMs,
      });
      channel.ack(msg);
      return;
    }

    if (error instanceof RateLimitError) {
      const retryDelayMs =
        error.window === "rpd"
          ? (deps.rpdRetryDelayMs ?? getMsUntilNextUtcDay(Date.now(), recoveryIntervalMs))
          : recoveryIntervalMs;
      log.warn("Job deferred due to rate limit; scheduling demand-driven recovery sweep", {
        fileId,
        window: error.window,
        retryDelayMs,
        durationMs,
      });
      channel.nack(msg, false, false);
      scheduleRecoverySweep(retryDelayMs);
      return;
    }

    log.error("Job failed", {
      fileId,
      error,
      durationMs,
      rssMb: getRssMb(),
    });
    channel.nack(msg, false, false);
    scheduleRecoverySweep(recoveryIntervalMs);
  };

  const handleMessage = async (msg: ConsumeMessage | null): Promise<void> => {
    if (!msg) {
      return;
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(msg.content.toString());
    } catch (parseError: unknown) {
      log.error("Failed to parse job JSON payload", { error: parseError });
      channel.nack(msg, false, false);
      return;
    }

    const parsed = FileProcessJobPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      log.error("Invalid job payload schema; rejecting message", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      channel.nack(msg, false, false);
      return;
    }

    const payload = parsed.data;
    const startTime = Date.now();
    const abortController = new AbortController();

    log.info("Processing job", { fileId: payload.file_id, rssMb: getRssMb() });

    const jobPromise = (async () => {
      try {
        await jobProcessor(payload, {
          db: database,
          storage: storageClient,
          logger: log,
          llmProvider: llm,
          uploadsBucket: bucket,
          signal: abortController.signal,
          onActiveLeaseSkipped: () => scheduleRecoverySweep(recoveryIntervalMs),
        });

        log.info("Job completed successfully", {
          fileId: payload.file_id,
          durationMs: Date.now() - startTime,
          rssMb: getRssMb(),
        });
        channel.ack(msg);
      } catch (error: unknown) {
        handleJobError(error, payload.file_id, msg, Date.now() - startTime);
      } finally {
        activeJob = null;
      }
    })();

    activeJob = {
      fileId: payload.file_id,
      abortController,
      promise: jobPromise,
    };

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
