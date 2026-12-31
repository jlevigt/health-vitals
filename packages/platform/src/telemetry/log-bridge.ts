/**
 * Lightweight bridge forwarding Pino structured logs to the active
 * OpenTelemetry LoggerProvider when telemetry is enabled.
 *
 * Completely dormant (no-op) when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset.
 */

import { type AnyValue, type Logger as OtelLogger, SeverityNumber } from "@opentelemetry/api-logs";

export type LogLevelName = "debug" | "info" | "warn" | "error";

const SEVERITY_MAP: Record<LogLevelName, { number: SeverityNumber; text: string }> = {
  debug: { number: SeverityNumber.DEBUG, text: "DEBUG" },
  info: { number: SeverityNumber.INFO, text: "INFO" },
  warn: { number: SeverityNumber.WARN, text: "WARN" },
  error: { number: SeverityNumber.ERROR, text: "ERROR" },
};

let activeOtelLogger: OtelLogger | null = null;

export function setOtelLogSink(logger: OtelLogger | null): void {
  activeOtelLogger = logger;
}

export function getOtelLogSink(): OtelLogger | null {
  return activeOtelLogger;
}

function toSafeAttributeValue(value: unknown): AnyValue | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return value.message;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toSafeAttributeValue(item)).filter((item) => item !== undefined);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function emitOtelLog(
  level: LogLevelName,
  serviceName: string,
  msg: string,
  data?: Record<string, unknown>,
): void {
  if (!activeOtelLogger) {
    return;
  }

  try {
    const severity = SEVERITY_MAP[level];
    const attributes: Record<string, AnyValue> = {
      "logger.name": serviceName,
    };

    if (data) {
      for (const [key, value] of Object.entries(data)) {
        const safe = toSafeAttributeValue(value);
        if (safe !== undefined) {
          attributes[key] = safe;
        }
      }
    }

    activeOtelLogger.emit({
      severityNumber: severity.number,
      severityText: severity.text,
      body: msg,
      attributes,
    });
  } catch {
    // Telemetry must never break application logging or control flow.
  }
}
