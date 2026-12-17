/**
 * API Dependency Container
 *
 * Central location for all infrastructure dependencies.
 * All feature routes should import infrastructure from here.
 */

import {
  createDbPool,
  createLogger,
  createQueueConnection,
  createStorageClient,
  type Database,
  type Logger,
  type MailProvider,
  MockMailProvider,
  NodeMailerProvider,
  type QueueConnection,
  ResendProvider,
  type StorageClient,
} from "@health-vitals/platform";
import { apiEnv as env } from "@health-vitals/platform/config/env";

// === Logger ===
export const logger: Logger = createLogger({ name: "api" });

// === Database ===
const dbLogger = createLogger({ name: "db" });

export const db: Database = createDbPool({
  connectionString: env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

db.on("error", (err) => {
  dbLogger.warn("Unexpected error on idle database client; pool will reconnect on next query", {
    message: err.message,
  });
});

// === Storage ===
export const uploadsBucket: string = env.STORAGE_BUCKET;

export const storage: StorageClient = createStorageClient({
  endpoint: env.STORAGE_ENDPOINT,
  region: env.STORAGE_REGION,
  accessKeyId: env.STORAGE_ACCESS_KEY,
  secretAccessKey: env.STORAGE_SECRET_KEY,
  forcePathStyle: true,
  bucket: uploadsBucket,
});

// === Queue (API is publisher) ===
let _queue: QueueConnection | null = null;

export async function getQueue(): Promise<QueueConnection> {
  if (!_queue) {
    logger.info("Connecting to RabbitMQ...");
    try {
      _queue = await createQueueConnection(env.RABBITMQ_URL);
      logger.info("RabbitMQ connection established");
    } catch (error) {
      logger.error("Failed to connect to RabbitMQ", { error });
      // API cannot function without queue for async tasks, fail fast or let it throw
      throw error;
    }
  }
  return _queue;
}

// === Mail Provider ===
const mailProviderType = env.MAIL_PROVIDER || "nodemailer";
const resendApiKey = env.RESEND_API_KEY;

let mailer: MailProvider;

if (env.NODE_ENV === "test") {
  mailer = new MockMailProvider();
} else if (mailProviderType === "resend" && resendApiKey) {
  mailer = new ResendProvider(logger, resendApiKey, env.MAIL_FROM);
} else {
  // Fallback to nodemailer (or mock if no config, but NodeMailerProvider handles its own config)
  mailer = new NodeMailerProvider(logger, env.MAIL_FROM);
}

export const mailProvider = mailer;

// === Cleanup ===
export async function shutdown(): Promise<void> {
  if (_queue) {
    try {
      await _queue.close();
    } catch (error) {
      logger.warn("Error closing RabbitMQ connection during API shutdown", { error });
    } finally {
      _queue = null;
    }
  }

  await db.end();
}

// Note: API does NOT use LLM directly — worker handles LLM calls
