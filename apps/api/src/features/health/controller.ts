import type { Database, Logger, QueueConnection, StorageClient } from "@health-vitals/platform";
import { apiEnv as env } from "@health-vitals/platform/config/env";
import type { Request, Response } from "express";
import { db, getQueue, logger, storage } from "@/container.ts";

export interface HealthControllerDeps {
  db: Database;
  storage: StorageClient;
  getQueue: () => Promise<QueueConnection>;
  logger: Logger;
  getVersion: () => string;
}

const defaultDeps: HealthControllerDeps = {
  db,
  storage,
  getQueue,
  logger,
  getVersion: () => env.APP_VERSION,
};

export class HealthController {
  constructor(private readonly deps: HealthControllerDeps = defaultDeps) {}

  live = (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      version: this.deps.getVersion(),
      uptime: process.uptime(),
      timestamp: Date.now(),
    });
  };

  handle = async (_req: Request, res: Response) => {
    const healthcheck = {
      uptime: process.uptime(),
      message: "OK",
      version: this.deps.getVersion(),
      timestamp: Date.now(),
      db: "disconnected",
      storage: "disconnected",
      queue: "disconnected",
      memory: process.memoryUsage(),
    };

    let allHealthy = true;

    // 1. Check Database
    try {
      await this.deps.db.query("SELECT 1");
      healthcheck.db = "connected";
    } catch (error) {
      this.deps.logger.error(`Health check DB query failed: ${error}`);
      allHealthy = false;
    }

    // 2. Check Storage (S3/Minio)
    try {
      const storageHealthy = await this.deps.storage.checkConnection();
      healthcheck.storage = storageHealthy ? "connected" : "disconnected";
      if (!storageHealthy) {
        allHealthy = false;
      }
    } catch (error) {
      this.deps.logger.error(`Health check Storage failed: ${error}`);
      allHealthy = false;
    }

    // 3. Check Queue (RabbitMQ)
    try {
      const qConn = await this.deps.getQueue();
      const queueHealthy = await qConn.channel.checkConnection();
      healthcheck.queue = queueHealthy ? "connected" : "disconnected";
      if (!queueHealthy) {
        allHealthy = false;
      }
    } catch (error) {
      this.deps.logger.error(`Health check Queue failed: ${error}`);
      allHealthy = false;
    }

    if (allHealthy) {
      res.status(200).json(healthcheck);
    } else {
      healthcheck.message = "DEGRADED";
      res.status(503).json(healthcheck);
    }
  };
}
