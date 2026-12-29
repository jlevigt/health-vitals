import { apiEnv as env } from "@health-vitals/platform/config/env";
import { Router } from "express";
import { db, getQueue, logger, storage } from "@/container.ts";
import { HealthController } from "./controller.ts";

const healthRouter = Router();
const healthController = new HealthController({
  db,
  storage,
  getQueue,
  logger,
  getVersion: () => env.APP_VERSION,
});

healthRouter.get("/", healthController.handle);
healthRouter.get("/live", healthController.live);

export { healthRouter };
