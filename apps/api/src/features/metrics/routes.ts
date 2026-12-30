import { apiEnv as env } from "@health-vitals/platform/config/env";
import { Router } from "express";
import { metricsRegistry } from "@/container.ts";
import { MetricsController } from "./controller.ts";

const metricsRouter = Router();
const metricsController = new MetricsController({
  registry: metricsRegistry,
  getToken: () => env.METRICS_TOKEN,
});

metricsRouter.get("/", metricsController.handle);

export { metricsRouter };
