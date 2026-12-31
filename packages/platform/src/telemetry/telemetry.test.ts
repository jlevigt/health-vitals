import { afterEach, describe, expect, it } from "bun:test";
import { context, propagation, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import {
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import {
  createHttpTelemetry,
  createWorkerTelemetry,
  emitOtelLog,
  getActiveTraceFields,
  initTelemetry,
  injectTraceparent,
  normalizeHttpRoute,
  readDbPoolStats,
  registerDbPoolTelemetry,
  setOtelLogSink,
  withExtractedTraceparent,
  withSpan,
} from "./index.ts";

describe("telemetry", () => {
  afterEach(() => {
    setOtelLogSink(null);
    propagation.disable();
    trace.disable();
    context.disable();
  });

  it("stays completely dormant when otlpEndpoint is omitted or blank", async () => {
    const handle = initTelemetry({
      serviceName: "test-service",
      otlpEndpoint: "   ",
    });

    expect(handle.enabled).toBe(false);
    expect(getActiveTraceFields()).toEqual({});
    expect(injectTraceparent()).toBeUndefined();
    await handle.shutdown();
  });

  it("normalizes UUID and numeric path segments to prevent cardinality explosion", () => {
    expect(normalizeHttpRoute("/")).toBe("/");
    expect(
      normalizeHttpRoute("/v1/files/550e8400-e29b-41d4-a716-446655440000/upload-complete?foo=bar"),
    ).toBe("/v1/files/:id/upload-complete");
    expect(normalizeHttpRoute("/v1/reports/12345/observations")).toBe(
      "/v1/reports/:id/observations",
    );
    expect(normalizeHttpRoute("/v1/files/abc", "/v1/files/:file_id")).toBe("/v1/files/:file_id");
  });

  it("propagates W3C traceparent across async boundaries and injects trace_id/span_id", async () => {
    const ctxManager = new AsyncLocalStorageContextManager();
    ctxManager.enable();
    context.setGlobalContextManager(ctxManager);
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());

    const exporter = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    });
    trace.setGlobalTracerProvider(provider);
    const tracer = provider.getTracer("test");

    let capturedTraceparent: string | undefined;
    let apiTraceFields: { trace_id?: string; span_id?: string } = {};
    let workerTraceFields: { trace_id?: string; span_id?: string } = {};

    await withSpan(
      tracer,
      "POST /v1/files/:id/upload-complete",
      async () => {
        apiTraceFields = getActiveTraceFields();
        capturedTraceparent = injectTraceparent();
      },
      { kind: SpanKind.SERVER },
    );

    expect(capturedTraceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);

    await withExtractedTraceparent(capturedTraceparent, async () => {
      await withSpan(
        tracer,
        "rabbitmq.consume file_processing",
        async () => {
          workerTraceFields = getActiveTraceFields();
        },
        { kind: SpanKind.CONSUMER },
      );
    });

    expect(workerTraceFields.trace_id).toBe(apiTraceFields.trace_id);
    expect(workerTraceFields.span_id).not.toBe(apiTraceFields.span_id);

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(2);
    expect(spans[1]?.spanContext().traceId).toBe(spans[0]?.spanContext().traceId);

    await provider.shutdown();
  });

  it("records exceptions and sets ERROR status in withSpan", async () => {
    const ctxManager = new AsyncLocalStorageContextManager();
    ctxManager.enable();
    context.setGlobalContextManager(ctxManager);

    const exporter = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    });
    const tracer = provider.getTracer("test");

    await expect(
      withSpan(tracer, "failing.stage", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    const [span] = exporter.getFinishedSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.status.message).toBe("boom");
    await provider.shutdown();
  });

  it("records HTTP, DB pool, and worker OTel metrics", async () => {
    const metricExporter = new InMemoryMetricExporter(1);
    const reader = new PeriodicExportingMetricReader({
      exporter: metricExporter,
      exportIntervalMillis: 60_000,
    });
    const meterProvider = new MeterProvider({ readers: [reader] });
    const meter = meterProvider.getMeter("test");

    const http = createHttpTelemetry(meter);
    http.recordRequest({
      method: "get",
      route: "/v1/files",
      statusCode: 200,
      durationSeconds: 0.042,
    });

    const dbMock = { totalCount: 5, idleCount: 3, waitingCount: 1 };
    expect(readDbPoolStats(dbMock)).toEqual({
      totalCount: 5,
      idleCount: 3,
      waitingCount: 1,
      activeCount: 2,
    });
    registerDbPoolTelemetry(meter, dbMock);

    const worker = createWorkerTelemetry(meter);
    worker.recordJobStarted();
    worker.recordJobFinished("succeeded", 1.5);
    worker.recordDlqMessage("invalid_json");
    worker.recordRecoverySweep({ requeuedExpiredLeases: 2 });
    worker.recordRecoveryError();

    await meterProvider.forceFlush();
    const metricNames = metricExporter
      .getMetrics()
      .flatMap((resourceMetrics) =>
        resourceMetrics.scopeMetrics.flatMap((scope) =>
          scope.metrics.map((m) => m.descriptor.name),
        ),
      );

    expect(metricNames).toContain("http_server_requests_total");
    expect(metricNames).toContain("http_server_request_duration_seconds");
    expect(metricNames).toContain("db_pool_connections_total");
    expect(metricNames).toContain("db_pool_connections_active");
    expect(metricNames).toContain("worker_jobs_total");
    expect(metricNames).toContain("worker_job_duration_seconds");
    expect(metricNames).toContain("worker_active_jobs");
    expect(metricNames).toContain("worker_dlq_messages_total");
    expect(metricNames).toContain("worker_recovery_sweeps_total");
    expect(metricNames).toContain("worker_recovery_requeued_stale_total");

    await meterProvider.shutdown();
  });

  it("bridges structured Pino logs into OTel LogRecords when sink is active", async () => {
    const logExporter = new InMemoryLogRecordExporter();
    const loggerProvider = new LoggerProvider({
      processors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
    });
    setOtelLogSink(loggerProvider.getLogger("api"));

    emitOtelLog("warn", "api", "Upstream retry triggered", {
      attempt: 2,
      ok: false,
      detail: new Error("timeout"),
    });

    const [record] = logExporter.getFinishedLogRecords();
    expect(record?.body).toBe("Upstream retry triggered");
    expect(record?.severityText).toBe("WARN");
    expect(record?.attributes.attempt).toBe(2);
    expect(record?.attributes.ok).toBe(false);
    expect(record?.attributes.detail).toBe("timeout");
    expect(record?.attributes["logger.name"]).toBe("api");

    await loggerProvider.shutdown();
  });
});
