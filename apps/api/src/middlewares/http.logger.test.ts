import { describe, expect, it } from "bun:test";
import { Writable } from "node:stream";
import { CORRELATION_ID_MAX_LENGTH, CorrelationIdSchema } from "@health-vitals/contracts";
import express from "express";
import pino from "pino";
import request from "supertest";
import {
  createHttpLogger,
  getRequestId,
  REQUEST_ID_RESPONSE_HEADER,
  resolveRequestId,
} from "./http.logger.ts";

function createTestLoggerAndLines() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  const logger = pino({ level: "info" }, stream);
  const parseLines = (): Array<Record<string, unknown>> =>
    lines
      .join("")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  return { logger, parseLines };
}

function createTestApp() {
  const { logger, parseLines } = createTestLoggerAndLines();
  const app = express();
  app.use(createHttpLogger(logger));
  app.get("/ping", (req, res) => {
    req.log.info("handling ping");
    res.status(200).json({
      requestId: req.requestId,
      helperRequestId: getRequestId(req),
      pinoReqId: req.id,
    });
  });
  app.get("/boom", (_req, res) => {
    res.status(500).json({ error: "boom" });
  });
  return { app, parseLines };
}

describe("httpLogger correlation IDs", () => {
  it("accepts safe X-Request-Id headers and rejects missing, oversized, or unsafe values", () => {
    expect(resolveRequestId("req_abc-123.45")).toBe("req_abc-123.45");
    expect(resolveRequestId("  trimmed-id-1  ")).toBe("trimmed-id-1");
    expect(resolveRequestId(["first-valid", "second-valid"])).toBe("first-valid");

    const maxLenId = "a".repeat(CORRELATION_ID_MAX_LENGTH);
    expect(resolveRequestId(maxLenId)).toBe(maxLenId);

    const invalidInputs: Array<string | string[] | undefined> = [
      undefined,
      "",
      "   ",
      "a".repeat(CORRELATION_ID_MAX_LENGTH + 1),
      "bad id with spaces",
      "bad\r\ninjected",
      "bad/path",
      "bad:colon",
      ["invalid id!", "second-valid"],
    ];

    for (const input of invalidInputs) {
      const resolved = resolveRequestId(input);
      expect(CorrelationIdSchema.safeParse(resolved).success).toBe(true);
      expect(resolved).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    }
  });

  it("echoes a valid incoming X-Request-Id and binds requestId to Pino logs", async () => {
    const { app, parseLines } = createTestApp();
    const incomingId = "trace_2026-12-29.001";

    const res = await request(app).get("/ping").set(REQUEST_ID_RESPONSE_HEADER, incomingId);

    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toBe(incomingId);
    expect(res.body).toEqual({
      requestId: incomingId,
      helperRequestId: incomingId,
      pinoReqId: incomingId,
    });

    const records = parseLines();
    expect(records.length).toBeGreaterThanOrEqual(2);
    const handlerLog = records.find((r) => r.msg === "handling ping");
    const completionLog = records.find((r) => r.msg === "request completed");
    expect(handlerLog?.requestId).toBe(incomingId);
    expect(completionLog?.requestId).toBe(incomingId);
  });

  it("generates and echoes a UUIDv4 when X-Request-Id is missing or unsafe", async () => {
    const { app, parseLines } = createTestApp();

    const missingRes = await request(app).get("/ping");
    const missingId = missingRes.headers["x-request-id"];
    expect(missingRes.status).toBe(200);
    expect(missingId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(missingRes.body.requestId).toBe(missingId);
    expect(missingRes.body.helperRequestId).toBe(missingId);

    const unsafeRes = await request(app).get("/ping").set(REQUEST_ID_RESPONSE_HEADER, "bad id!");
    const unsafeId = unsafeRes.headers["x-request-id"];
    expect(unsafeRes.status).toBe(200);
    expect(unsafeId).not.toBe("bad id!");
    expect(unsafeId).not.toBe(missingId);
    expect(unsafeRes.body.requestId).toBe(unsafeId);

    const records = parseLines();
    const requestIds = records
      .filter((r) => r.msg === "handling ping")
      .map((r) => r.requestId as string);
    expect(requestIds).toEqual([missingId, unsafeId]);
  });

  it("echoes X-Request-Id and logs requestId on 500 responses", async () => {
    const { app, parseLines } = createTestApp();
    const incomingId = "err-req-500";

    const res = await request(app).get("/boom").set(REQUEST_ID_RESPONSE_HEADER, incomingId);

    expect(res.status).toBe(500);
    expect(res.headers["x-request-id"]).toBe(incomingId);

    const records = parseLines();
    const errorLog = records.find((r) => r.msg === "request errored");
    expect(errorLog?.requestId).toBe(incomingId);
  });
});
