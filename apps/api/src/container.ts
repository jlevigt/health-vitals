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
import {
  createHttpTelemetry,
  initTelemetry,
  registerDbPoolTelemetry,
} from "@health-vitals/platform/telemetry";

// === Telemetry (Push OTLP/HTTP protobuf — dormant when OTEL_EXPORTER_OTLP_ENDPOINT is unset) ===
export const telemetry = initTelemetry({
  serviceName: "health-vitals-api",
  serviceVersion: env.APP_VERSION,
  environment: env.NODE_ENV,
  otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
});

// === Logger ===
export const logger: Logger = createLogger({ name: "api" });

// === Database ===
const dbLogger = createLogger({ name: "db" });

export const db: Database = createDbPool({
  connectionString: env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// === RED / USE Telemetry Instruments ===
export const httpTelemetry = createHttpTelemetry(telemetry.meter);
registerDbPoolTelemetry(telemetry.meter, db);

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
let _queueConnectPromise: Promise<QueueConnection> | null = null;

export async function getQueue(): Promise<QueueConnection> {
  if (_queue) {
    return _queue;
  }

  if (!_queueConnectPromise) {
    _queueConnectPromise = (async () => {
      logger.info("Connecting to RabbitMQ...");
      try {
        const connection = await createQueueConnection(env.RABBITMQ_URL);
        connection.onClose((reason) => {
          if (_queue === connection) {
            _queue = null;
            logger.warn("RabbitMQ connection closed; will reconnect on next request", {
              reason: reason instanceof Error ? reason.message : String(reason ?? "unknown"),
            });
          }
        });
        _queue = connection;
        logger.info("RabbitMQ connection established");
        return connection;
      } catch (error) {
        logger.error("Failed to connect to RabbitMQ", { error });
        throw error;
      } finally {
        _queueConnectPromise = null;
      }
    })();
  }

  return _queueConnectPromise;
}

// === Mail Provider ===
const mailProviderType = env.MAIL_PROVIDER || "nodemailer";
const resendApiKey = env.RESEND_API_KEY;

let mailer: MailProvider;

if (env.NODE_ENV === "test" || mailProviderType === "mock") {
  mailer = new MockMailProvider();
} else if (mailProviderType === "resend" && resendApiKey) {
  mailer = new ResendProvider(logger, resendApiKey, env.MAIL_FROM);
} else {
  // Local/custom SMTP when MAIL_HOST is set; otherwise Ethereal test fallback
  mailer = new NodeMailerProvider(logger, env.MAIL_FROM, {
    host: env.MAIL_HOST,
    port: env.MAIL_PORT,
    user: env.MAIL_USER,
    pass: env.MAIL_PASS,
  });
}

export const mailProvider = mailer;

// === Cleanup ===
export async function shutdown(): Promise<void> {
  _queueConnectPromise = null;
  if (_queue) {
    const queueToClose = _queue;
    _queue = null;
    try {
      await queueToClose.close();
    } catch (error) {
      logger.warn("Error closing RabbitMQ connection during API shutdown", { error });
    }
  }

  await db.end();
  await telemetry.shutdown();
}

// Note: API does NOT use LLM directly — worker handles LLM calls
