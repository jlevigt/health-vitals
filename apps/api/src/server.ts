import type { Server } from "node:http";
import { apiEnv as env } from "@health-vitals/platform/config/env";
import { createApp } from "@/app.ts";
import { logger, shutdown } from "@/container.ts";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function getRssMb(): number {
  return Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
}

const app = createApp();
const PORT = env.PORT || 3000;

const endpoint =
  env.NODE_ENV === "production" ? "https://binderlex.com" : `http://localhost:${PORT}`;

const server: Server = app.listen(PORT, () => {
  logger.info(`Server running at ${endpoint}`, {
    version: env.APP_VERSION,
    nodeEnv: env.NODE_ENV,
    region: env.FLY_REGION ?? "local",
    port: PORT,
    rssMb: getRssMb(),
  });
});

let isShuttingDown = false;

async function handleShutdown(signal: NodeJS.Signals): Promise<void> {
  if (isShuttingDown) {
    logger.warn("Duplicate shutdown signal received; ignoring", { signal });
    return;
  }

  isShuttingDown = true;
  const startedAt = Date.now();
  logger.info("Graceful shutdown initiated", {
    signal,
    version: env.APP_VERSION,
    rssMb: getRssMb(),
  });

  const forceTimer = setTimeout(() => {
    logger.error("API shutdown timed out waiting for connections to drain; exiting forcefully", {
      timeoutMs: SHUTDOWN_TIMEOUT_MS,
    });
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    await shutdown();
    clearTimeout(forceTimer);
    logger.info("API shutdown complete", {
      signal,
      durationMs: Date.now() - startedAt,
    });
    process.exit(0);
  } catch (error) {
    clearTimeout(forceTimer);
    logger.error("Error during API shutdown", { signal, error });
    process.exit(1);
  }
}

process.on("SIGTERM", () => {
  void handleShutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void handleShutdown("SIGINT");
});
