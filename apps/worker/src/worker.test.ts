import { describe, expect, it, mock } from "bun:test";
import type {
  ConsumeMessage,
  Database,
  LLMProvider,
  Logger,
  QueueChannel,
  QueueConnection,
  StorageClient,
} from "@health-vitals/platform";
import { JobAbortedError, RateLimitError } from "./consumers/ai-extraction/llm-processor.ts";
import { getMsUntilNextUtcDay, startWorkerRuntime } from "./runtime.ts";

function createLoggerMock(): Logger {
  const logger: Logger = {
    info: mock(() => {}),
    warn: mock(() => {}),
    error: mock(() => {}),
    debug: mock(() => {}),
    child: mock(() => logger),
  };
  return logger;
}

function createFakeMessage(body: unknown): ConsumeMessage {
  return {
    content: Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
  } as ConsumeMessage;
}

function createMockQueue() {
  let consumerCallback: ((msg: ConsumeMessage | null) => void) | null = null;
  let closeCallback: ((reason?: unknown) => void) | null = null;

  const channel: QueueChannel = {
    assertQueue: mock(async () => {}),
    sendToQueue: mock(() => true),
    consume: mock(async (_queue, cb) => {
      consumerCallback = cb;
      return { consumerTag: "tag-worker-1" };
    }),
    cancel: mock(async () => {}),
    ack: mock(() => {}),
    nack: mock(() => {}),
    prefetch: mock(async () => {}),
    checkConnection: mock(async () => true),
    close: mock(async () => {}),
  };

  const connection: QueueConnection = {
    channel,
    onClose(cb) {
      closeCallback = cb;
    },
    close: mock(async () => {}),
  };

  return {
    connection,
    channel,
    deliver: (msg: ConsumeMessage) => {
      consumerCallback?.(msg);
    },
    triggerUnexpectedClose: (reason?: unknown) => {
      closeCallback?.(reason);
    },
  };
}

describe("WorkerRuntime lifecycle & resilience", () => {
  const validPayload = {
    file_id: "11111111-1111-4111-8111-111111111111",
    object_key: "22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111.pdf",
    user_id: "22222222-2222-4222-8222-222222222222",
    enqueued_at: "2026-11-28T14:00:00.000Z",
  };

  it("rejects malformed JSON and invalid payload schemas with nack(false, false)", async () => {
    const queue = createMockQueue();
    const processJob = mock(async () => {});
    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery: async () => {},
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    const malformed = createFakeMessage("{not-json");
    const invalidSchema = createFakeMessage({ file_id: "not-a-uuid" });

    queue.deliver(malformed);
    queue.deliver(invalidSchema);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(processJob).not.toHaveBeenCalled();
    expect(queue.channel.nack).toHaveBeenCalledWith(malformed, false, false);
    expect(queue.channel.nack).toHaveBeenCalledWith(invalidSchema, false, false);

    await runtime.shutdown("SIGTERM");
  });

  it("drains an active in-flight job on SIGTERM and acks before exiting 0", async () => {
    const queue = createMockQueue();
    const onExit = mock(() => {});
    const onShutdownResources = mock(async () => {});
    let finishJob!: () => void;

    const processJob = mock(
      () =>
        new Promise<void>((resolve) => {
          finishJob = resolve;
        }),
    );

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery: async () => {},
      onShutdownResources,
      onExit,
      drainTimeoutMs: 500,
      abortGraceMs: 200,
      recoveryIntervalMs: 0,
    });

    const msg = createFakeMessage({ ...validPayload, extra_v2_field: "ignored" });
    queue.deliver(msg);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const shutdownPromise = runtime.shutdown("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Consumer must be cancelled immediately while job is still finishing
    expect(queue.channel.cancel).toHaveBeenCalledWith("tag-worker-1");
    expect(onExit).not.toHaveBeenCalled();

    finishJob();
    const exitCode = await shutdownPromise;

    expect(exitCode).toBe(0);
    expect(queue.channel.ack).toHaveBeenCalledWith(msg);
    expect(onShutdownResources).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(0);
  });

  it("triggers cooperative AbortSignal when drain window expires and leaves aborted job unacked", async () => {
    const queue = createMockQueue();
    const onExit = mock(() => {});

    const processJob = mock(
      (_payload, ctx: { signal: AbortSignal }) =>
        new Promise<void>((_resolve, reject) => {
          ctx.signal.addEventListener("abort", () => reject(new JobAbortedError()));
        }),
    );

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery: async () => {},
      onShutdownResources: async () => {},
      onExit,
      drainTimeoutMs: 20,
      abortGraceMs: 200,
      recoveryIntervalMs: 0,
    });

    const msg = createFakeMessage(validPayload);
    queue.deliver(msg);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const exitCode = await runtime.shutdown("SIGTERM");

    expect(exitCode).toBe(0);
    expect(queue.channel.ack).not.toHaveBeenCalled();
    expect(queue.channel.nack).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledWith(0);
  });

  it("exits non-zero without mutating DB if an in-flight job remains unsettled after AbortSignal", async () => {
    const queue = createMockQueue();
    const onExit = mock(() => {});
    const dbQuery = mock(async () => ({ rows: [] }));

    const processJob = mock(() => new Promise<void>(() => {})); // intentionally hangs

    const runtime = await startWorkerRuntime({
      db: { query: dbQuery } as unknown as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery: async () => {},
      onShutdownResources: async () => {},
      onExit,
      drainTimeoutMs: 15,
      abortGraceMs: 15,
      recoveryIntervalMs: 0,
    });

    queue.deliver(createFakeMessage(validPayload));
    await new Promise((resolve) => setTimeout(resolve, 5));

    const exitCode = await runtime.shutdown("SIGTERM");

    expect(exitCode).toBe(1);
    expect(dbQuery).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledWith(1);
  });

  it("exits with code 1 immediately on unexpected RabbitMQ close so supervisor restarts worker", async () => {
    const queue = createMockQueue();
    const onExit = mock(() => {});

    await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery: async () => {},
      onShutdownResources: async () => {},
      onExit,
      recoveryIntervalMs: 0,
    });

    queue.triggerUnexpectedClose(new Error("socket reset by broker"));

    expect(onExit).toHaveBeenCalledWith(1);
  });

  it("runs recovery once on startup and stops polling when idle", async () => {
    const queue = createMockQueue();
    const runRecovery = mock(async () => ({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: false,
    }));

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 15,
    });

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(runRecovery).toHaveBeenCalledTimes(1);

    await runtime.shutdown("SIGTERM");
  });

  it("reschedules recovery while pending work exists and stops once drained", async () => {
    const queue = createMockQueue();
    let sweepCalls = 0;
    const runRecovery = mock(async () => {
      sweepCalls++;
      return {
        requeuedExpiredLeases: 0,
        terminatedExhausted: 0,
        republishedOrphanedQueued: 0,
        cleanedAbandonedUploads: 0,
        hasRemainingPendingWork: sweepCalls < 3,
      };
    });

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 15,
    });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(runRecovery).toHaveBeenCalledTimes(3);

    await runtime.shutdown("SIGTERM");
  });

  it("cooperatively backs off and requeues on RPM and TPM RateLimitError without scheduling recovery sweeps", async () => {
    const queue = createMockQueue();
    const runRecovery = mock(async () => ({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: false,
    }));

    let nextError: RateLimitError = new RateLimitError("rpm", 25);
    const processJob = mock(async () => {
      throw nextError;
    });

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 15,
      rpmBackoffFallbackMs: 25,
    });

    // Startup sweep (1)
    expect(runRecovery).toHaveBeenCalledTimes(1);

    // RPM error with explicit retryAfterMs sleeps cooperatively then requeues
    const rpmMsg = createFakeMessage(validPayload);
    queue.deliver(rpmMsg);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(queue.channel.nack).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(queue.channel.nack).toHaveBeenCalledWith(rpmMsg, false, true);
    expect(runRecovery).toHaveBeenCalledTimes(1);

    // TPM error with explicit retryAfterMs sleeps cooperatively then requeues
    nextError = new RateLimitError("tpm", 25);
    const tpmMsg = createFakeMessage(validPayload);
    queue.deliver(tpmMsg);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(queue.channel.nack).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(queue.channel.nack).toHaveBeenCalledWith(tpmMsg, false, true);
    expect(runRecovery).toHaveBeenCalledTimes(1);

    // RPM error without retryAfterMs uses rpmBackoffFallbackMs
    nextError = new RateLimitError("rpm");
    const fallbackMsg = createFakeMessage(validPayload);
    queue.deliver(fallbackMsg);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(queue.channel.nack).toHaveBeenCalledWith(fallbackMsg, false, true);
    expect(runRecovery).toHaveBeenCalledTimes(1);

    await runtime.shutdown("SIGTERM");
  });

  it("aborts RPM backoff immediately on SIGTERM, leaves message unacked, and exits 0 promptly", async () => {
    const queue = createMockQueue();
    const onExit = mock(() => {});

    const processJob = mock(async () => {
      throw new RateLimitError("rpm", 5_000);
    });

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery: async () => {},
      onShutdownResources: async () => {},
      onExit,
      drainTimeoutMs: 5_000,
      abortGraceMs: 500,
      recoveryIntervalMs: 0,
    });

    const msg = createFakeMessage(validPayload);
    queue.deliver(msg);
    await new Promise((resolve) => setTimeout(resolve, 15));

    const shutdownStart = Date.now();
    const exitCode = await runtime.shutdown("SIGTERM");
    const shutdownElapsedMs = Date.now() - shutdownStart;

    expect(exitCode).toBe(0);
    expect(shutdownElapsedMs).toBeLessThan(500);
    expect(queue.channel.ack).not.toHaveBeenCalled();
    expect(queue.channel.nack).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledWith(0);
  });

  it("drops message and schedules rpdRetryDelayMs recovery sweep on RPD RateLimitError", async () => {
    const queue = createMockQueue();
    const runRecovery = mock(async () => ({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: false,
    }));

    const processJob = mock(async () => {
      throw new RateLimitError("rpd");
    });

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 15,
      rpdRetryDelayMs: 60,
    });

    // Startup sweep (1)
    expect(runRecovery).toHaveBeenCalledTimes(1);

    // RPD error drops message (nack false, false) and schedules sweep at rpdRetryDelayMs (60ms)
    const rpdMsg = createFakeMessage(validPayload);
    queue.deliver(rpdMsg);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(queue.channel.nack).toHaveBeenCalledWith(rpdMsg, false, false);
    expect(runRecovery).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(runRecovery).toHaveBeenCalledTimes(2);

    await runtime.shutdown("SIGTERM");
  });

  it("schedules a follow-up recovery sweep when an active lease is skipped", async () => {
    const queue = createMockQueue();
    const runRecovery = mock(async () => ({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: false,
    }));

    const processJob = mock(async (_payload, ctx: { onActiveLeaseSkipped?: () => void }) => {
      ctx.onActiveLeaseSkipped?.();
    });

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob,
      runRecovery,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 15,
    });

    expect(runRecovery).toHaveBeenCalledTimes(1);
    queue.deliver(createFakeMessage(validPayload));

    await new Promise((resolve) => setTimeout(resolve, 45));
    expect(runRecovery).toHaveBeenCalledTimes(2);

    await runtime.shutdown("SIGTERM");
  });

  it("stops retrying transient recovery errors after maxRecoveryErrorRetries", async () => {
    const queue = createMockQueue();
    const runRecovery = mock(async () => {
      throw new Error("Connection terminated due to connection timeout");
    });

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger: createLoggerMock(),
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 10,
      maxRecoveryErrorRetries: 2,
    });

    // Startup (1) + retry 1 (10ms) + retry 2 (20ms) = 3 calls total, then stops
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(runRecovery).toHaveBeenCalledTimes(3);

    await runtime.shutdown("SIGTERM");
  });

  it("computes delay until next UTC day rollover with minimum floor", () => {
    const middayUtc = Date.UTC(2026, 11, 17, 12, 0, 0);
    expect(getMsUntilNextUtcDay(middayUtc, 120_000)).toBe(12 * 3600 * 1000 + 5_000);

    const nearMidnightUtc = Date.UTC(2026, 11, 17, 23, 59, 50);
    expect(getMsUntilNextUtcDay(nearMidnightUtc, 120_000)).toBe(120_000);
  });
});
