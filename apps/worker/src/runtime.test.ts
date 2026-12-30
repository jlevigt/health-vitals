import { describe, expect, it, mock } from "bun:test";
import {
  type ConsumeMessage,
  type Database,
  type DeadLetterEnvelope,
  type LLMProvider,
  type Logger,
  type QueueChannel,
  type QueueConnection,
  Queues,
  type StorageClient,
} from "@health-vitals/platform";
import { startWorkerRuntime } from "./runtime.ts";

function createTestLogger() {
  const error = mock((_msg: string, _data?: Record<string, unknown>) => {});
  const logger: Logger = {
    info: mock(() => {}),
    warn: mock(() => {}),
    error,
    debug: mock(() => {}),
    child: mock(() => logger),
  };
  return { logger, error };
}

function createFakeMessage(body: string): ConsumeMessage {
  return {
    content: Buffer.from(body, "utf8"),
  } as ConsumeMessage;
}

function createMockQueue(sendToQueueImpl?: QueueChannel["sendToQueue"]) {
  let consumerCallback: ((msg: ConsumeMessage | null) => void) | null = null;
  const assertQueue = mock(async () => {});
  const sendToQueue = mock(sendToQueueImpl ?? (() => true));
  const nack = mock(() => {});
  const ack = mock(() => {});

  const channel: QueueChannel = {
    assertQueue,
    sendToQueue,
    consume: mock(async (_queue, cb) => {
      consumerCallback = cb;
      return { consumerTag: "tag-dlq-test" };
    }),
    cancel: mock(async () => {}),
    ack,
    nack,
    prefetch: mock(async () => {}),
    checkConnection: mock(async () => true),
    close: mock(async () => {}),
  };

  const connection: QueueConnection = {
    channel,
    onClose: () => {},
    close: mock(async () => {}),
  };

  return {
    connection,
    assertQueue,
    sendToQueue,
    nack,
    ack,
    deliver: (msg: ConsumeMessage) => consumerCallback?.(msg),
  };
}

describe("WorkerRuntime DLQ routing (N/N+1 safe)", () => {
  it("asserts file_processing with durable:true only and no x-dead-letter-exchange args", async () => {
    const queue = createMockQueue();
    const { logger } = createTestLogger();

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery: async () => undefined,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    expect(queue.assertQueue).toHaveBeenCalledWith(Queues.FILE_PROCESSING, { durable: true });
    const args = queue.assertQueue.mock.calls[0] as unknown[];
    expect(args).toHaveLength(2);
    expect(JSON.stringify(args[1])).not.toContain("x-dead-letter-exchange");

    await runtime.shutdown("SIGTERM");
  });

  it("publishes invalid JSON to file_processing.dlq before nack(false, false)", async () => {
    const callOrder: string[] = [];
    const queue = createMockQueue(() => {
      callOrder.push("dlq_publish");
      return true;
    });
    queue.nack.mockImplementation(() => {
      callOrder.push("nack");
    });

    const { logger } = createTestLogger();
    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery: async () => undefined,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    const rawBody = "{not-valid-json";
    const msg = createFakeMessage(rawBody);
    queue.deliver(msg);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(callOrder).toEqual(["dlq_publish", "nack"]);
    expect(queue.assertQueue).toHaveBeenCalledWith(Queues.FILE_PROCESSING_DLQ, { durable: true });
    expect(queue.sendToQueue).toHaveBeenCalledTimes(1);

    const [dlqName, content, options] = queue.sendToQueue.mock.calls[0] as [
      string,
      Buffer,
      { persistent?: boolean; contentType?: string },
    ];
    expect(dlqName).toBe(Queues.FILE_PROCESSING_DLQ);
    expect(options).toEqual({ persistent: true, contentType: "application/json" });

    const envelope = JSON.parse(content.toString("utf8")) as DeadLetterEnvelope;
    expect(envelope.original_queue).toBe(Queues.FILE_PROCESSING);
    expect(envelope.reason).toBe("invalid_json");
    expect(envelope.raw_body).toBe(rawBody);
    expect(Number.isNaN(Date.parse(envelope.failed_at))).toBe(false);
    expect(envelope.issues).toBeUndefined();
    expect(queue.nack).toHaveBeenCalledWith(msg, false, false);

    await runtime.shutdown("SIGTERM");
  });

  it("publishes schema-invalid payload with issues and correlation_id to file_processing.dlq before nack", async () => {
    const queue = createMockQueue();
    const { logger } = createTestLogger();
    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery: async () => undefined,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    const rawBody = JSON.stringify({ file_id: "not-a-uuid", correlation_id: "req-abc-123" });
    const msg = createFakeMessage(rawBody);
    queue.deliver(msg);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(queue.sendToQueue).toHaveBeenCalledTimes(1);
    const [, content] = queue.sendToQueue.mock.calls[0] as [string, Buffer];
    const envelope = JSON.parse(content.toString("utf8")) as DeadLetterEnvelope;

    expect(envelope.original_queue).toBe(Queues.FILE_PROCESSING);
    expect(envelope.reason).toBe("invalid_schema");
    expect(envelope.raw_body).toBe(rawBody);
    expect(envelope.correlation_id).toBe("req-abc-123");
    expect(envelope.issues?.some((issue) => issue.path === "file_id")).toBe(true);
    expect(queue.nack).toHaveBeenCalledWith(msg, false, false);

    await runtime.shutdown("SIGTERM");
  });

  it("logs structured error and still nacks without requeue when DLQ publish fails", async () => {
    const queue = createMockQueue(() => {
      throw new Error("DLQ broker unavailable");
    });
    const { logger, error } = createTestLogger();

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {},
      runRecovery: async () => undefined,
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    const msg = createFakeMessage("{broken");
    queue.deliver(msg);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(error).toHaveBeenCalledWith(
      "Failed to publish malformed message to dead-letter queue",
      expect.objectContaining({
        dlqQueue: Queues.FILE_PROCESSING_DLQ,
        originalQueue: Queues.FILE_PROCESSING,
        reason: "invalid_json",
        error: "DLQ broker unavailable",
      }),
    );
    expect(queue.nack).toHaveBeenCalledWith(msg, false, false);

    await runtime.shutdown("SIGTERM");
  });

  it("records optional WorkerMetricsRecorder hooks for jobs, DLQ, and recovery sweeps", async () => {
    const queue = createMockQueue();
    const { logger } = createTestLogger();
    const recordedOutcomes: Array<{ outcome: string; duration: number }> = [];
    const dlqReasons: string[] = [];
    const started = mock(() => {});
    const recoveryOk = mock(() => {});
    const recoveryError = mock(() => {});
    let shouldFailJob = false;

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue: queue.connection,
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async () => {
        if (shouldFailJob) {
          throw new Error("boom");
        }
      },
      runRecovery: async () => ({
        requeuedExpiredLeases: 1,
        terminatedExhausted: 0,
        republishedOrphanedQueued: 2,
        cleanedAbandonedUploads: 0,
        hasRemainingPendingWork: false,
      }),
      metrics: {
        recordJobStarted: started,
        recordJobFinished: (outcome, duration) => {
          recordedOutcomes.push({ outcome, duration });
        },
        recordDlqMessage: (reason) => {
          dlqReasons.push(reason);
        },
        recordRecoverySweep: recoveryOk,
        recordRecoveryError: recoveryError,
      },
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    const validPayload = JSON.stringify({
      file_id: "11111111-1111-4111-8111-111111111111",
      object_key: "22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111.pdf",
      user_id: "22222222-2222-4222-8222-222222222222",
      enqueued_at: "2026-11-28T14:00:00.000Z",
    });

    queue.deliver(createFakeMessage(validPayload));
    await new Promise((resolve) => setTimeout(resolve, 10));

    shouldFailJob = true;
    queue.deliver(createFakeMessage(validPayload));
    await new Promise((resolve) => setTimeout(resolve, 10));

    queue.deliver(createFakeMessage("{invalid"));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(started).toHaveBeenCalledTimes(2);
    expect(recordedOutcomes.map((entry) => entry.outcome)).toEqual(["succeeded", "failed"]);
    expect(recordedOutcomes.every((entry) => entry.duration >= 0)).toBe(true);
    expect(dlqReasons).toEqual(["invalid_json"]);
    expect(recoveryOk).toHaveBeenCalledTimes(1);
    expect(recoveryError).toHaveBeenCalledTimes(0);

    await runtime.shutdown("SIGTERM");
  });
});
