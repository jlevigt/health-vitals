import type { LoggerOptions, Logger as PinoLogger } from "pino";
import pino from "pino";
import { getLogLevelEnv, isProductionEnv } from "../config/env.ts";
import { getActiveTraceFields } from "../telemetry/context.ts";
import { emitOtelLog } from "../telemetry/log-bridge.ts";
import type { Logger, LoggerConfig } from "./interface.ts";

/**
 * Create a Pino logger instance
 */
export function createLogger(config?: LoggerConfig): Logger {
  const isDev = !isProductionEnv();
  const usePretty = config?.pretty ?? isDev;
  const serviceName = config?.name ?? "app";

  const options: LoggerOptions = {
    name: serviceName,
    level: config?.level ?? getLogLevelEnv() ?? (isDev ? "debug" : "info"),
    mixin: () => getActiveTraceFields(),
    ...(usePretty && {
      transport: {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "SYS:standard",
          ignore: "pid,hostname",
        },
      },
    }),
  };

  const logger = pino(options);

  return wrapLogger(logger, serviceName);
}

/**
 * Wrap Pino logger to match Logger interface
 */
function wrapLogger(
  logger: PinoLogger,
  serviceName: string,
  bindings?: Record<string, unknown>,
): Logger {
  const mergeBindings = (data?: Record<string, unknown>): Record<string, unknown> | undefined => {
    if (!bindings && !data) {
      return undefined;
    }
    return { ...bindings, ...data };
  };

  return {
    info(msg: string, data?: Record<string, unknown>) {
      if (data) {
        logger.info(data, msg);
      } else {
        logger.info(msg);
      }
      emitOtelLog("info", serviceName, msg, mergeBindings(data));
    },
    error(msg: string, data?: Record<string, unknown>) {
      if (data) {
        logger.error(data, msg);
      } else {
        logger.error(msg);
      }
      emitOtelLog("error", serviceName, msg, mergeBindings(data));
    },
    warn(msg: string, data?: Record<string, unknown>) {
      if (data) {
        logger.warn(data, msg);
      } else {
        logger.warn(msg);
      }
      emitOtelLog("warn", serviceName, msg, mergeBindings(data));
    },
    debug(msg: string, data?: Record<string, unknown>) {
      if (data) {
        logger.debug(data, msg);
      } else {
        logger.debug(msg);
      }
      emitOtelLog("debug", serviceName, msg, mergeBindings(data));
    },
    child(childBindings: Record<string, unknown>): Logger {
      return wrapLogger(logger.child(childBindings), serviceName, mergeBindings(childBindings));
    },
  };
}

export type { PinoLogger };
