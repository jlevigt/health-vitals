/**
 * Worker Entry Point
 *
 * Consumes file processing jobs from RabbitMQ with:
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
import { env } from "@health-vitals/platform/config/env";
import { processFileJob } from "./consumers/ai-extraction/handler.ts";
import { JobAbortedError, LeaseLostError } from "./consumers/ai-extraction/llm-processor.ts";
import {
  db,
  getQueue,
  llmProvider,
  logger,
  shutdown,
  storage,
  uploadsBucket,
} from "./container.ts";
import { recoverStaleAndOrphanedJobs } from "./recovery.ts";

const PREFETCH_COUNT = 1; // Process one job at a time for rate limiting
export const DEFAULT_DRAIN_TIMEOUT_MS = 45_000;
export const DEFAULT_ABORT_GRACE_MS = 8_000;
const RECOVERY_INTERVAL_MS = 120_000;

function getRssMb(): number {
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
    },
  ) => Promise<void>;
  runRecovery?: () => Promise<void>;
  onShutdownResources: () => Promise<void>;
  onExit: (code: number) => void;
  drainTimeoutMs?: number;
  abortGraceMs?: number;
  recoveryIntervalMs?: number;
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
  const channel = queue.channel;

  let isShuttingDown = false;
  let activeJob: ActiveJob | null = null;
  let recoveryTimer: ReturnType<typeof setInterval> | null = null;

  await channel.assertQueue(Queues.FILE_PROCESSING, { durable: true });
  await channel.prefetch(PREFETCH_COUNT);

  const runRecoverySweep = async () => {
    if (isShuttingDown) {
      return;
    }
    try {
      if (deps.runRecovery) {
        await deps.runRecovery();
      } else {
        await recoverStaleAndOrphanedJobs(database, channel, log);
      }
    } catch (error: unknown) {
      log.warn("Stale/orphaned job recovery sweep failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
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
        });

        log.info("Job completed successfully", {
          fileId: payload.file_id,
          durationMs: Date.now() - startTime,
          rssMb: getRssMb(),
        });
        channel.ack(msg);
      } catch (error: unknown) {
        if (error instanceof JobAbortedError) {
          // Leave unacked so RabbitMQ redelivers after shutdown; lease recovery
          // guarantees safe resumption once this worker exits.
          log.warn("Job aborted during graceful shutdown; leaving message unacked", {
            fileId: payload.file_id,
            durationMs: Date.now() - startTime,
          });
          return;
        }

        if (error instanceof LeaseLostError) {
          log.warn("Job lease lost to another attempt; acking superseded delivery", {
            fileId: payload.file_id,
            durationMs: Date.now() - startTime,
          });
          channel.ack(msg);
          return;
        }

        log.error("Job failed", {
          fileId: payload.file_id,
          error,
          durationMs: Date.now() - startTime,
          rssMb: getRssMb(),
        });
        channel.nack(msg, false, false);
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
    if (recoveryTimer) {
      clearInterval(recoveryTimer);
    }
    onExit(1);
  });

  // Run initial recovery sweep on startup and schedule periodic sweeps
  await runRecoverySweep();
  if (recoveryIntervalMs > 0) {
    recoveryTimer = setInterval(() => {
      void runRecoverySweep();
    }, recoveryIntervalMs);
    recoveryTimer.unref();
  }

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

    if (recoveryTimer) {
      clearInterval(recoveryTimer);
      recoveryTimer = null;
    }

    try {
      await channel.cancel(consumerTag);
    } catch (error: unknown) {
      log.warn("Failed to cancel RabbitMQ consumer during shutdown", {
        consumerTag,
        message: error instanceof Error ? error.message : String(error),
      });
    }

    let exitCode = 0;
    if (activeJob) {
      const drained = await waitWithTimeout(activeJob.promise, drainTimeoutMs);
      if (!drained && activeJob) {
        log.warn("In-flight job exceeded drain window; triggering cooperative AbortSignal", {
          fileId: activeJob.fileId,
          drainTimeoutMs,
        });
        activeJob.abortController.abort();

        const abortedCleanly = await waitWithTimeout(activeJob.promise, abortGraceMs);
        if (!abortedCleanly) {
          // NEVER mutate files.status while the handler promise is still running;
          // exit non-zero and let lease expiration recover safely after death.
          log.error(
            "In-flight job did not settle after AbortSignal; exiting non-zero for lease recovery",
            {
              fileId: activeJob.fileId,
              abortGraceMs,
            },
          );
          exitCode = 1;
        }
      }
    }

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

async function main(): Promise<void> {
  logger.info("Starting worker...", {
    version: env.APP_VERSION,
    nodeEnv: env.NODE_ENV,
    region: env.FLY_REGION ?? "local",
    rssMb: getRssMb(),
  });

  // Test database connection
  try {
    await db.query("SELECT 1");
    logger.info("Database connection established");
  } catch (error: unknown) {
    logger.error("Failed to connect to database", {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    process.exit(1);
  }

  // Connect to RabbitMQ (retries handled in container)
  const queue = await getQueue();

  const runtime = await startWorkerRuntime({
    db,
    queue,
    storage,
    logger,
    llmProvider,
    uploadsBucket,
    onShutdownResources: shutdown,
    onExit: (code) => process.exit(code),
  });

  logger.info(`Worker started, consuming from '${Queues.FILE_PROCESSING}'`, {
    consumerTag: runtime.consumerTag,
    version: env.APP_VERSION,
    rssMb: getRssMb(),
  });

  process.on("SIGINT", () => {
    void runtime.shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void runtime.shutdown("SIGTERM");
  });
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    logger.error("Fatal worker startup error", {
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  });
}
