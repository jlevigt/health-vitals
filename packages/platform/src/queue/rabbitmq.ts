import amqp, { type Channel, type ConsumeMessage } from "amqplib";
import type { QueueChannel, QueueConnection } from "./interface.ts";

const DEFAULT_HEARTBEAT_SECONDS = 30;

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

  return {
    channel: wrapChannel(channel),
    onClose(callback: (reason?: unknown) => void) {
      if (notifiedClose) {
        callback(lastError);
        return;
      }
      closeListeners.push(callback);
    },
    async close() {
      notifiedClose = true;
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
function wrapChannel(channel: Channel): QueueChannel {
  return {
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
      await channel.close();
    },
  };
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
  await channel.assertQueue(queue, { durable: true });

  return channel.sendToQueue(queue, Buffer.from(JSON.stringify(job)), {
    persistent: options?.persistent ?? true,
    contentType: "application/json",
  });
}

/**
 * Queue names used across the application
 */
export const Queues = {
  FILE_PROCESSING: "file_processing",
} as const;

export type QueueName = (typeof Queues)[keyof typeof Queues];

export type { Channel, ConsumeMessage };
