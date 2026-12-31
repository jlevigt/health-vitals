import { describe, expect, it, mock } from "bun:test";
import {
  createInMemoryTracerHarness,
  getActiveTraceFields,
  type HttpRequestMetricSample,
  type HttpTelemetry,
  SpanStatusCode,
} from "@health-vitals/platform/telemetry";
import express from "express";
import request from "supertest";
import { createTelemetryMiddleware } from "./telemetry.middleware.ts";

describe("createTelemetryMiddleware", () => {
  it("creates server spans, extracts upstream traceparent, and records normalized metrics", async () => {
    const harness = createInMemoryTracerHarness("api-test");

    const samples: HttpRequestMetricSample[] = [];
    const httpTelemetry: HttpTelemetry = {
      recordRequest: mock((sample: HttpRequestMetricSample) => {
        samples.push(sample);
      }),
    };

    let handlerTraceFields: { trace_id?: string; span_id?: string } = {};

    const app = express();
    app.use(createTelemetryMiddleware(harness.tracer, httpTelemetry));
    app.get("/v1/files/:file_id", (_req, res) => {
      handlerTraceFields = getActiveTraceFields();
      res.status(200).json({ ok: true });
    });

    const upstreamTraceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const res = await request(app)
      .get("/v1/files/550e8400-e29b-41d4-a716-446655440000")
      .set("traceparent", `00-${upstreamTraceId}-00f067aa0ba902b7-01`);

    expect(res.status).toBe(200);
    expect(handlerTraceFields.trace_id).toBe(upstreamTraceId);
    expect(samples).toHaveLength(1);
    expect(samples[0]).toMatchObject({
      method: "GET",
      route: "/v1/files/:file_id",
      statusCode: 200,
    });

    const [span] = harness.getFinishedSpans();
    expect(span?.name).toBe("GET /v1/files/:file_id");
    expect(span?.spanContext().traceId).toBe(upstreamTraceId);
    expect(span?.status.code).toBe(SpanStatusCode.OK);
    await harness.shutdown();
  });

  it("collapses unmatched 404 routes and marks 5xx spans as ERROR", async () => {
    const harness = createInMemoryTracerHarness("api-test");

    const samples: HttpRequestMetricSample[] = [];
    const httpTelemetry: HttpTelemetry = {
      recordRequest: mock((sample: HttpRequestMetricSample) => {
        samples.push(sample);
      }),
    };

    const app = express();
    app.use(createTelemetryMiddleware(harness.tracer, httpTelemetry));
    app.get("/boom", (_req, res) => {
      res.status(500).json({ error: true });
    });

    await request(app).get("/does-not-exist/random-path");
    await request(app).get("/boom");

    expect(samples[0]?.route).toBe("/unmatched");
    expect(samples[0]?.statusCode).toBe(404);
    expect(samples[1]?.route).toBe("/boom");
    expect(samples[1]?.statusCode).toBe(500);

    const spans = harness.getFinishedSpans();
    expect(spans[1]?.status.code).toBe(SpanStatusCode.ERROR);
    await harness.shutdown();
  });
});
