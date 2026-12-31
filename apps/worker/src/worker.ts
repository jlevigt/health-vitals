/**
 * Worker Entry Point
 *
 * Dependency-injection root wiring container resources into startWorkerRuntime.
 */

import { Queues } from "@health-vitals/platform";
import { workerEnv as env } from "@health-vitals/platform/config/env";
import {
  db,
  getQueue,
  llmProvider,
  logger,
  shutdown,
  storage,
  telemetry,
  uploadsBucket,
  workerTelemetry,
} from "./container.ts";
import { getRssMb, startWorkerRuntime } from "./runtime.ts";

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
    metrics: workerTelemetry,
    tracer: telemetry.tracer,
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
