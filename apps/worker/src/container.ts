/**
 * Worker Dependency Container
 *
 * Central location for all infrastructure dependencies.
 * All job handlers should receive dependencies from here.
 */

import {
  createDbPool,
  createLLMProvider,
  createLogger,
  createQueueConnection,
  createStorageClient,
  type Database,
  type LLMProvider,
  type Logger,
  type QueueConnection,
  type StorageClient,
} from "@health-vitals/platform";
import { workerEnv as env } from "@health-vitals/platform/config/env";
import {
  createWorkerTelemetry,
  initTelemetry,
  registerDbPoolTelemetry,
} from "@health-vitals/platform/telemetry";

// === Telemetry (Push OTLP/HTTP protobuf — dormant when OTEL_EXPORTER_OTLP_ENDPOINT is unset) ===
export const telemetry = initTelemetry({
  serviceName: "health-vitals-worker",
  serviceVersion: env.APP_VERSION,
  environment: env.NODE_ENV,
  otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
});

// === Logger ===
export const logger: Logger = createLogger({ name: "worker" });

// === Database ===
export const db: Database = createDbPool({
  connectionString: env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

db.on("error", (err) => {
  logger.warn("Unexpected error on idle database client; pool will reconnect on next query", {
    message: err.message,
  });
});

// === Worker Telemetry Instruments ===
export const workerTelemetry = createWorkerTelemetry(telemetry.meter);
registerDbPoolTelemetry(telemetry.meter, db);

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

// === Queue ===
let _queue: QueueConnection | null = null;

export async function getQueue(): Promise<QueueConnection> {
  if (_queue) {
    return _queue;
  }

  const maxRetries = 10;
  const retryDelay = 5000;

  for (let i = 1; i <= maxRetries; i++) {
    try {
      logger.info(`Connecting to RabbitMQ (attempt ${i}/${maxRetries})...`);
      _queue = await createQueueConnection(env.RABBITMQ_URL);
      logger.info("RabbitMQ connection established");
      return _queue;
    } catch (error) {
      if (i === maxRetries) {
        logger.error("Failed to connect to RabbitMQ after maximum retries", { error });
        process.exit(1);
      }
      logger.warn(`Failed to connect to RabbitMQ, retrying in ${retryDelay / 1000}s...`);
      await new Promise((resolve) => setTimeout(resolve, retryDelay));
    }
  }

  throw new Error("Failed to connect to RabbitMQ");
}

// === LLM Provider ===
export const llmProvider: LLMProvider = createLLMProvider(
  {
    provider: env.LLM_PROVIDER,
    geminiApiKey: env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    ollamaModel: env.OLLAMA_MODEL,
  },
  logger,
);

// === Cleanup ===
export async function shutdown(): Promise<void> {
  logger.info("Shutting down worker...");

  try {
    if (_queue) {
      await _queue.close();
    }
    await db.end();
    await telemetry.shutdown();
    logger.info("Worker shutdown complete");
  } catch (error) {
    logger.error("Error during shutdown", { error });
    throw error;
  }
}
