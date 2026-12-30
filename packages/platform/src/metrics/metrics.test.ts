import { describe, expect, it } from "bun:test";
import {
  createHttpMetrics,
  createWorkerMetrics,
  escapeHelp,
  escapeLabelValue,
  MetricsRegistry,
  normalizeRoute,
  readDbPoolStats,
  registerDbPoolMetrics,
} from "./index.ts";

describe("metrics registry & Prometheus 0.0.4 serialization", () => {
  it("escapes help descriptions and label values according to Prometheus text format", () => {
    expect(escapeHelp("line1\\path\nline2")).toBe("line1\\\\path\\nline2");
    expect(escapeLabelValue('say "hi"\\bye\nnow')).toBe('say \\"hi\\"\\\\bye\\nnow');
  });

  it("normalizes routes by stripping query/hash/trailing slash and collapsing IDs", () => {
    expect(normalizeRoute("/")).toBe("/");
    expect(normalizeRoute("/v1/files/?status=QUEUED#top")).toBe("/v1/files");
    expect(normalizeRoute("/v1/files/550e8400-e29b-41d4-a716-446655440000/download")).toBe(
      "/v1/files/:id/download",
    );
    expect(normalizeRoute("/v1/reports/123456/observations")).toBe("/v1/reports/:id/observations");
    expect(normalizeRoute("/v1/tokens/0123456789abcdef0123456789abcdef")).toBe("/v1/tokens/:id");
    expect(normalizeRoute("/health/live")).toBe("/health/live");
  });

  it("serializes Counter, Gauge, and Histogram with canonical label order and sorted buckets", () => {
    const registry = new MetricsRegistry();
    const counter = registry.createCounter({
      name: "demo_requests_total",
      help: "Requests\ncount \\ total",
      labelNames: ["method", "route"],
    });
    const gauge = registry.createGauge({
      name: "demo_active",
      help: "Active items",
    });
    const histogram = registry.createHistogram({
      name: "demo_latency_seconds",
      help: "Latency histogram",
      labelNames: ["route"],
      buckets: [1, 0.1, 0.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY],
    });

    counter.inc({ route: '/a"b\\c\nd', method: "GET" });
    counter.inc({ method: "GET", route: '/a"b\\c\nd' }, 2);
    gauge.set(5);
    gauge.inc({}, 2);
    gauge.dec({}, 3);

    histogram.observe(0.05, { route: "/ok" });
    histogram.observe(0.3, { route: "/ok" });
    histogram.observe(2.0, { route: "/ok" });

    const output = registry.collect();

    expect(output).toContain("# HELP demo_requests_total Requests\\ncount \\\\ total");
    expect(output).toContain("# TYPE demo_requests_total counter");
    expect(output).toContain('demo_requests_total{method="GET",route="/a\\"b\\\\c\\nd"} 3');

    expect(output).toContain("# TYPE demo_active gauge");
    expect(output).toContain("demo_active 4");

    expect(output).toContain("# TYPE demo_latency_seconds histogram");
    expect(output).toContain('demo_latency_seconds_bucket{route="/ok",le="0.1"} 1');
    expect(output).toContain('demo_latency_seconds_bucket{route="/ok",le="0.5"} 2');
    expect(output).toContain('demo_latency_seconds_bucket{route="/ok",le="1"} 2');
    expect(output).toContain('demo_latency_seconds_bucket{route="/ok",le="+Inf"} 3');
    expect(output).toContain('demo_latency_seconds_count{route="/ok"} 3');
    expect(output).toContain('demo_latency_seconds_sum{route="/ok"} 2.35');
    expect(output.endsWith("\n")).toBe(true);
  });

  it("rejects duplicate metric names, reserved le label, and negative counter increments", () => {
    const registry = new MetricsRegistry();
    const counter = registry.createCounter({ name: "c_total", help: "count" });

    expect(() => registry.createCounter({ name: "c_total", help: "dup" })).toThrow();
    expect(() =>
      registry.createHistogram({
        name: "h_bad",
        help: "bad",
        labelNames: ["le"],
        buckets: [1],
      }),
    ).toThrow();
    expect(() => counter.inc({}, -1)).toThrow(RangeError);
    expect(() => counter.inc({}, Number.NaN)).toThrow(RangeError);
  });

  it("enforces maxSeries cardinality cap without throwing", () => {
    const registry = new MetricsRegistry();
    const counter = registry.createCounter({
      name: "capped_total",
      help: "Capped counter",
      labelNames: ["id"],
      maxSeries: 2,
    });

    counter.inc({ id: "a" });
    counter.inc({ id: "b" });
    counter.inc({ id: "c" });
    counter.inc({ id: "a" });

    expect(counter.get({ id: "a" })).toBe(2);
    expect(counter.get({ id: "b" })).toBe(1);
    expect(counter.get({ id: "c" })).toBe(0);
  });

  it("safely reads optional DB pool USE stats and skips missing or throwing getters", () => {
    expect(readDbPoolStats(null)).toBeNull();
    expect(readDbPoolStats({})).toBeNull();

    const throwingDb = {
      get totalCount() {
        throw new Error("boom");
      },
      get idleCount() {
        return 2;
      },
    };
    expect(readDbPoolStats(throwingDb)).toEqual({
      totalCount: 0,
      idleCount: 2,
      waitingCount: 0,
      activeCount: 0,
    });

    const registry = new MetricsRegistry();
    const pool = { totalCount: 7, idleCount: 4, waitingCount: 2 };
    registerDbPoolMetrics(registry, pool);
    const output = registry.collect();

    expect(output).toContain("db_pool_connections_total 7");
    expect(output).toContain("db_pool_connections_idle 4");
    expect(output).toContain("db_pool_connections_active 3");
    expect(output).toContain("db_pool_connections_waiting 2");
  });

  it("records HTTP RED and Worker metrics presets", () => {
    const registry = new MetricsRegistry();
    const http = createHttpMetrics(registry);
    const worker = createWorkerMetrics(registry);

    http.recordRequest({
      method: "get",
      route: "/v1/files/:id",
      statusCode: 200,
      durationSeconds: 0.042,
    });

    worker.recordJobStarted();
    worker.recordJobFinished("succeeded", 12.5);
    worker.recordDlqMessage("invalid_json");
    worker.recordRecoverySweep({
      requeuedExpiredLeases: 2,
      terminatedExhausted: 1,
      republishedOrphanedQueued: 3,
    });
    worker.recordRecoveryError();

    const output = registry.collect();

    expect(output).toContain(
      'http_requests_total{method="GET",route="/v1/files/:id",status_code="200"} 1',
    );
    expect(output).toContain(
      'http_request_duration_seconds_count{method="GET",route="/v1/files/:id",status_code="200"} 1',
    );
    expect(output).toContain("worker_active_jobs 0");
    expect(output).toContain('worker_jobs_total{outcome="succeeded"} 1');
    expect(output).toContain('worker_dlq_messages_total{reason="invalid_json"} 1');
    expect(output).toContain('worker_recovery_sweeps_total{outcome="ok"} 1');
    expect(output).toContain('worker_recovery_sweeps_total{outcome="error"} 1');
    expect(output).toContain("worker_recovery_requeued_stale_total 2");
    expect(output).toContain("worker_recovery_marked_terminal_total 1");
    expect(output).toContain("worker_recovery_republished_orphaned_total 3");
  });
});
