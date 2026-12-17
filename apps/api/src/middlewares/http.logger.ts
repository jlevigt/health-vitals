import { apiEnv as env } from "@health-vitals/platform/config/env";
import pino from "pino";
import { pinoHttp } from "pino-http";

// Create pino instance for structured HTTP logging
const pinoInstance = pino({
  name: "http",
  level: env.NODE_ENV === "test" ? "silent" : "info",
});

export const httpLogger = pinoHttp({ logger: pinoInstance });
