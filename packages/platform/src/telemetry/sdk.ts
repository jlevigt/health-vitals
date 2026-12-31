/**
 * Manual, Bun-safe OpenTelemetry SDK initializer (OTLP/HTTP protobuf).
 *
 * Strictly dormant (no exporters, timers, or context managers activated)
 * whenever `otlpEndpoint` is unset — keeping production 256 MB Fly Machines
 * at near-zero overhead while enabling full local observability under
 * `docker compose --profile observability`.
 */

import { context, type Meter, metrics, propagation, type Tracer, trace } from "@opentelemetry/api";
import { logs } from "@opentelemetry/api-logs";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-proto";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import {
  BatchSpanProcessor,
  InMemorySpanExporter,
  type ReadableSpan,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
  SEMRESATTRS_DEPLOYMENT_ENVIRONMENT,
} from "@opentelemetry/semantic-conventions";
import { setOtelLogSink } from "./log-bridge.ts";

export const DEFAULT_METRIC_EXPORT_INTERVAL_MS = 10_000;

export interface TelemetryConfig {
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  otlpEndpoint?: string;
  metricExportIntervalMs?: number;
}

export interface TelemetryHandle {
  enabled: boolean;
  tracer: Tracer;
  meter: Meter;
  shutdown(): Promise<void>;
}

/**
 * Resolve a tracer from the global provider (zero-cost no-op when dormant).
 */
export function getTracer(name: string): Tracer {
  return trace.getTracer(name);
}

/**
 * Initialize OpenTelemetry tracing, metrics, and log export via OTLP/HTTP protobuf.
 * When `config.otlpEndpoint` is empty/undefined, returns a dormant no-op handle.
 */
export function initTelemetry(config: TelemetryConfig): TelemetryHandle {
  const endpoint = config.otlpEndpoint?.trim().replace(/\/+$/, "");
  const version = config.serviceVersion ?? "dev";

  if (!endpoint) {
    return {
      enabled: false,
      tracer: trace.getTracer(config.serviceName, version),
      meter: metrics.getMeter(config.serviceName, version),
      async shutdown(): Promise<void> {
        // Dormant: nothing to flush or tear down.
      },
    };
  }

  const contextManager = new AsyncLocalStorageContextManager();
  contextManager.enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: config.serviceName,
    [ATTR_SERVICE_VERSION]: version,
    [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: config.environment ?? "development",
  });

  const traceExporter = new OTLPTraceExporter({
    url: `${endpoint}/v1/traces`,
  });
  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [new BatchSpanProcessor({ exporter: traceExporter })],
  });
  trace.setGlobalTracerProvider(tracerProvider);

  const metricExporter = new OTLPMetricExporter({
    url: `${endpoint}/v1/metrics`,
  });
  const meterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: metricExporter,
        exportIntervalMillis: config.metricExportIntervalMs ?? DEFAULT_METRIC_EXPORT_INTERVAL_MS,
      }),
    ],
  });
  metrics.setGlobalMeterProvider(meterProvider);

  const logExporter = new OTLPLogExporter({
    url: `${endpoint}/v1/logs`,
  });
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [new BatchLogRecordProcessor({ exporter: logExporter })],
  });
  logs.setGlobalLoggerProvider(loggerProvider);
  setOtelLogSink(loggerProvider.getLogger(config.serviceName, version));

  return {
    enabled: true,
    tracer: tracerProvider.getTracer(config.serviceName, version),
    meter: meterProvider.getMeter(config.serviceName, version),
    async shutdown(): Promise<void> {
      setOtelLogSink(null);
      await Promise.allSettled([
        tracerProvider.shutdown(),
        meterProvider.shutdown(),
        loggerProvider.shutdown(),
      ]);
      contextManager.disable();
    },
  };
}

export interface InMemoryTracerHarness {
  tracer: Tracer;
  getFinishedSpans(): ReadableSpan[];
  shutdown(): Promise<void>;
}

/**
 * Create an isolated in-memory tracer with W3C Trace Context propagation for
 * unit tests in consumer apps without exposing direct `@opentelemetry/*` deps.
 */
export function createInMemoryTracerHarness(name = "test"): InMemoryTracerHarness {
  const contextManager = new AsyncLocalStorageContextManager();
  contextManager.enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });

  return {
    tracer: provider.getTracer(name),
    getFinishedSpans: () => exporter.getFinishedSpans(),
    async shutdown(): Promise<void> {
      await provider.shutdown();
      propagation.disable();
      trace.disable();
      context.disable();
    },
  };
}
