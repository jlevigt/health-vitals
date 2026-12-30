import amqp, { type Channel, type ConsumeMessage } from "amqplib";
import type { QueueChannel, QueueConnection } from "./interface.ts";

const DEFAULT_HEARTBEAT_SECONDS = 30;

const assertedQueuesByChannel = new WeakMap<QueueChannel, Map<string, Promise<void>>>();

function clearChannelAssertCache(channel: QueueChannel): void {
  assertedQueuesByChannel.delete(channel);
}

function ensureQueueAsserted(
  channel: QueueChannel,
  queue: string,
  options?: { durable?: boolean },
): Promise<void> {
  const durable = options?.durable ?? true;
  const cacheKey = `${queue}:${durable}`;

  let channelCache = assertedQueuesByChannel.get(channel);
  if (!channelCache) {
    channelCache = new Map<string, Promise<void>>();
    assertedQueuesByChannel.set(channel, channelCache);
  }

  const cached = channelCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  let assertionPromise: Promise<void>;
  try {
    assertionPromise = channel.assertQueue(queue, { durable }).catch((error: unknown) => {
      if (channelCache.get(cacheKey) === assertionPromise) {
        channelCache.delete(cacheKey);
      }
      throw error;
    });
  } catch (error: unknown) {
    return Promise.reject(error);
  }

  channelCache.set(cacheKey, assertionPromise);
  return assertionPromise;
}

/**
 * Append a default AMQP heartbeat query param when not already configured so
 * managed brokers (e.g., CloudAMQP) detect dead TCP peers and keep idle
 * consumers alive instead of dropping silent sockets.
 */
function withDefaultHeartbeat(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has("heartbeat")) {
      parsed.searchParams.set("heartbeat", String(DEFAULT_HEARTBEAT_SECONDS));
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

/**
 * Create a connection to RabbitMQ
 */
export async function createQueueConnection(url: string): Promise<QueueConnection> {
  const connection = await amqp.connect(withDefaultHeartbeat(url));
  const closeListeners: Array<(reason?: unknown) => void> = [];
  let lastError: unknown;
  let notifiedClose = false;

  const notifyClose = (reason?: unknown) => {
    if (notifiedClose) {
      return;
    }
    notifiedClose = true;
    const effectiveReason = reason ?? lastError;
    for (const listener of closeListeners) {
      listener(effectiveReason);
    }
  };

  connection.on("error", (err: unknown) => {
    lastError = err;
  });
  connection.on("close", () => {
    notifyClose(lastError);
  });

  const channel = await connection.createChannel();
  channel.on("error", (err: unknown) => {
    lastError = err;
  });
  channel.on("close", () => {
    notifyClose(lastError);
  });

  const wrappedChannel = wrapChannel(channel);

  return {
    channel: wrappedChannel,
    onClose(callback: (reason?: unknown) => void) {
      if (notifiedClose) {
        callback(lastError);
        return;
      }
      closeListeners.push(callback);
    },
    async close() {
      notifiedClose = true;
      clearChannelAssertCache(wrappedChannel);
      try {
        await channel.close();
      } catch {
        // Channel may already be closed
      }
      try {
        await connection.close();
      } catch {
        // Connection may already be closed
      }
    },
  };
}

/**
 * Wrap amqplib channel to match QueueChannel interface
 */
export function wrapChannel(channel: Channel): QueueChannel {
  const wrapped: QueueChannel = {
    async assertQueue(queue: string, options?: { durable?: boolean }) {
      await channel.assertQueue(queue, options);
    },
    sendToQueue(
      queue: string,
      content: Buffer,
      options?: { persistent?: boolean; contentType?: string },
    ) {
      return channel.sendToQueue(queue, content, options);
    },
    async consume(queue: string, callback: (msg: ConsumeMessage | null) => void) {
      const reply = await channel.consume(queue, callback);
      return { consumerTag: reply.consumerTag };
    },
    async cancel(consumerTag: string) {
      await channel.cancel(consumerTag);
    },
    ack(msg: ConsumeMessage) {
      channel.ack(msg);
    },
    nack(msg: ConsumeMessage, allUpTo?: boolean, requeue?: boolean) {
      channel.nack(msg, allUpTo, requeue);
    },
    async prefetch(count: number) {
      await channel.prefetch(count);
    },
    async checkConnection() {
      try {
        // Verify the channel is alive against the built-in amq.direct exchange
        // (checkQueue("") returns 404 and closes the channel in AMQP 0-9-1)
        await channel.checkExchange("amq.direct");
        return true;
      } catch {
        return false;
      }
    },
    async close() {
      clearChannelAssertCache(wrapped);
      await channel.close();
    },
  };

  channel.on("close", () => {
    clearChannelAssertCache(wrapped);
  });

  return wrapped;
}

/**
 * Publish a typed job to a queue
 */
export async function publishJob<T extends object>(
  channel: QueueChannel,
  queue: string,
  job: T,
  options?: { persistent?: boolean },
): Promise<boolean> {
  await ensureQueueAsserted(channel, queue, { durable: true });

  return channel.sendToQueue(queue, Buffer.from(JSON.stringify(job)), {
    persistent: options?.persistent ?? true,
    contentType: "application/json",
  });
}

export interface DeadLetterIssue {
  path: string;
  message: string;
}

export interface DeadLetterEnvelope {
  original_queue: string;
  reason: string;
  failed_at: string;
  issues?: DeadLetterIssue[];
  raw_body: string;
  correlation_id?: string;
}

/**
 * Publish a failed or malformed message to a dead-letter queue without altering
 * the source queue's durable declaration arguments (N/N+1 safe).
 */
export async function publishToDeadLetter(
  channel: QueueChannel,
  dlqQueue: string,
  payload: DeadLetterEnvelope,
): Promise<boolean> {
  await ensureQueueAsserted(channel, dlqQueue, { durable: true });

  return channel.sendToQueue(dlqQueue, Buffer.from(JSON.stringify(payload)), {
    persistent: true,
    contentType: "application/json",
  });
}

/**
 * Queue names used across the application
 */
export const Queues = {
  FILE_PROCESSING: "file_processing",
  FILE_PROCESSING_DLQ: "file_processing.dlq",
} as const;

export type QueueName = (typeof Queues)[keyof typeof Queues];

export type { Channel, ConsumeMessage };
