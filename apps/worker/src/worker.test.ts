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
import { JobAbortedError } from "./consumers/ai-extraction/llm-processor.ts";
import { startWorkerRuntime } from "./runtime.ts";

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
});
