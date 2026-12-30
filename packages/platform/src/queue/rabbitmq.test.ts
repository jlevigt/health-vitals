import { describe, expect, it, mock } from "bun:test";
import { EventEmitter } from "node:events";
import type { Channel } from "amqplib";
import type { QueueChannel } from "./interface.ts";
import {
  type DeadLetterEnvelope,
  publishJob,
  publishToDeadLetter,
  Queues,
  wrapChannel,
} from "./rabbitmq.ts";

function createMockQueueChannel(
  assertQueueImpl: QueueChannel["assertQueue"] = async () => {},
): QueueChannel {
  return {
    assertQueue: mock(assertQueueImpl),
    sendToQueue: mock(() => true),
    consume: mock(async () => ({ consumerTag: "tag-1" })),
    cancel: mock(async () => {}),
    ack: mock(() => {}),
    nack: mock(() => {}),
    prefetch: mock(async () => {}),
    checkConnection: mock(async () => true),
    close: mock(async () => {}),
  };
}

function createFakeAmqpChannel() {
  const emitter = new EventEmitter();
  const assertQueue = mock(async () => ({
    queue: Queues.FILE_PROCESSING,
    messageCount: 0,
    consumerCount: 0,
  }));
  const sendToQueue = mock(() => true);
  const close = mock(async () => {});

  const rawChannel = Object.assign(emitter, {
    assertQueue,
    sendToQueue,
    consume: mock(async () => ({ consumerTag: "tag-1" })),
    cancel: mock(async () => ({ consumerTag: "tag-1" })),
    ack: mock(() => {}),
    nack: mock(() => {}),
    prefetch: mock(async () => {}),
    checkExchange: mock(async () => ({})),
    close,
  });

  return {
    rawChannel: rawChannel as unknown as Channel,
    emitter,
    assertQueue,
    sendToQueue,
    close,
  };
}

describe("RabbitMQ publishJob assertQueue cache", () => {
  it("invokes assertQueue only once across multiple sequential publishJob calls on the same QueueChannel", async () => {
    const channel = createMockQueueChannel();

    await publishJob(channel, Queues.FILE_PROCESSING, { file_id: "1" });
    await publishJob(channel, Queues.FILE_PROCESSING, { file_id: "2" });
    await publishJob(channel, Queues.FILE_PROCESSING, { file_id: "3" });

    expect(channel.assertQueue).toHaveBeenCalledTimes(1);
    expect(channel.assertQueue).toHaveBeenCalledWith(Queues.FILE_PROCESSING, { durable: true });
    expect(channel.sendToQueue).toHaveBeenCalledTimes(3);
  });

  it("coalesces concurrent publishJob calls for the same queue onto a single assertQueue call", async () => {
    let resolveAssert!: () => void;
    const channel = createMockQueueChannel(
      () =>
        new Promise<void>((resolve) => {
          resolveAssert = resolve;
        }),
    );

    const p1 = publishJob(channel, Queues.FILE_PROCESSING, { file_id: "1" });
    const p2 = publishJob(channel, Queues.FILE_PROCESSING, { file_id: "2" });
    const p3 = publishJob(channel, Queues.FILE_PROCESSING, { file_id: "3" });

    expect(channel.assertQueue).toHaveBeenCalledTimes(1);

    resolveAssert();
    await Promise.all([p1, p2, p3]);

    expect(channel.assertQueue).toHaveBeenCalledTimes(1);
    expect(channel.sendToQueue).toHaveBeenCalledTimes(3);
  });

  it("re-invokes assertQueue for distinct QueueChannel instances (reconnect) and distinct queues", async () => {
    const channelA = createMockQueueChannel();
    const channelB = createMockQueueChannel();

    await publishJob(channelA, Queues.FILE_PROCESSING, { file_id: "1" });
    await publishJob(channelA, "other_queue", { file_id: "2" });
    await publishJob(channelB, Queues.FILE_PROCESSING, { file_id: "3" });

    expect(channelA.assertQueue).toHaveBeenCalledTimes(2);
    expect(channelB.assertQueue).toHaveBeenCalledTimes(1);
  });

  it("clears the assertQueue cache on wrapped.close() and on underlying channel close events", async () => {
    const { rawChannel, emitter, assertQueue } = createFakeAmqpChannel();
    const wrapped = wrapChannel(rawChannel);

    await publishJob(wrapped, Queues.FILE_PROCESSING, { file_id: "1" });
    await publishJob(wrapped, Queues.FILE_PROCESSING, { file_id: "2" });
    expect(assertQueue).toHaveBeenCalledTimes(1);

    // Explicit close clears cache
    await wrapped.close();
    await publishJob(wrapped, Queues.FILE_PROCESSING, { file_id: "3" });
    expect(assertQueue).toHaveBeenCalledTimes(2);

    // Broker-initiated channel "close" event clears cache
    emitter.emit("close");
    await publishJob(wrapped, Queues.FILE_PROCESSING, { file_id: "4" });
    expect(assertQueue).toHaveBeenCalledTimes(3);
  });

  it("evicts rejected assertQueue promises from cache and retries on the next publishJob call", async () => {
    let attempts = 0;
    const channel = createMockQueueChannel(async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error("AMQP channel error");
      }
    });

    await expect(publishJob(channel, Queues.FILE_PROCESSING, { file_id: "1" })).rejects.toThrow(
      "AMQP channel error",
    );
    expect(channel.assertQueue).toHaveBeenCalledTimes(1);
    expect(channel.sendToQueue).not.toHaveBeenCalled();

    // Next publishJob must re-attempt assertQueue and succeed
    await publishJob(channel, Queues.FILE_PROCESSING, { file_id: "2" });
    expect(channel.assertQueue).toHaveBeenCalledTimes(2);
    expect(channel.sendToQueue).toHaveBeenCalledTimes(1);

    // Subsequent publishJob uses the now-cached resolved assertion
    await publishJob(channel, Queues.FILE_PROCESSING, { file_id: "3" });
    expect(channel.assertQueue).toHaveBeenCalledTimes(2);
    expect(channel.sendToQueue).toHaveBeenCalledTimes(2);
  });
});

describe("RabbitMQ dead-letter queue (N/N+1 safe)", () => {
  it("defines FILE_PROCESSING_DLQ as file_processing.dlq and asserts queues without x-dead-letter-exchange args", async () => {
    expect(Queues.FILE_PROCESSING_DLQ).toBe("file_processing.dlq");

    const channel = createMockQueueChannel();
    await publishJob(channel, Queues.FILE_PROCESSING, { file_id: "1" });

    expect(channel.assertQueue).toHaveBeenCalledWith(Queues.FILE_PROCESSING, { durable: true });
    const firstCallArgs = (channel.assertQueue as ReturnType<typeof mock>).mock.calls[0];
    expect(firstCallArgs).toHaveLength(2);
    expect(firstCallArgs?.[1]).toEqual({ durable: true });
    expect(JSON.stringify(firstCallArgs?.[1])).not.toContain("x-dead-letter-exchange");
  });

  it("publishes persistent JSON DeadLetterEnvelope to file_processing.dlq and caches durable assertion", async () => {
    const channel = createMockQueueChannel();
    const envelope: DeadLetterEnvelope = {
      original_queue: Queues.FILE_PROCESSING,
      reason: "invalid_schema",
      failed_at: "2026-12-30T00:00:00.000Z",
      issues: [{ path: "file_id", message: "Invalid UUID" }],
      raw_body: '{"file_id":"bad"}',
      correlation_id: "corr-123",
    };

    const ok1 = await publishToDeadLetter(channel, Queues.FILE_PROCESSING_DLQ, envelope);
    const ok2 = await publishToDeadLetter(channel, Queues.FILE_PROCESSING_DLQ, envelope);

    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(channel.assertQueue).toHaveBeenCalledTimes(1);
    expect(channel.assertQueue).toHaveBeenCalledWith(Queues.FILE_PROCESSING_DLQ, { durable: true });

    const sendCall = (channel.sendToQueue as ReturnType<typeof mock>).mock.calls[0];
    expect(sendCall?.[0]).toBe(Queues.FILE_PROCESSING_DLQ);
    expect(JSON.parse((sendCall?.[1] as Buffer).toString("utf8"))).toEqual(envelope);
    expect(sendCall?.[2]).toEqual({ persistent: true, contentType: "application/json" });
  });
});
