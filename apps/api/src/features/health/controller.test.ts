import { describe, expect, it, mock } from "bun:test";
import type { Database, Logger, QueueConnection, StorageClient } from "@health-vitals/platform";
import type { Request, Response } from "express";
import { HealthController } from "./controller.ts";

function createLoggerMock(): Logger {
  const logger: Logger = {
    info: mock(() => {}),
    warn: mock(() => {}),
    error: mock(() => {}),
    debug: mock(() => {}),
    child: mock(() => logger),
  };
  return logger;
}

function createResponseMock() {
  let statusCode = 200;
  let body: unknown;

  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
  };
}

describe("HealthController", () => {
  it("returns 200 ok with APP_VERSION on /health/live without querying external dependencies", () => {
    const dbQuery = mock(async () => ({ rows: [] }));
    const storageCheck = mock(async () => true);
    const getQueue = mock(async () => ({}) as unknown as QueueConnection);

    const controller = new HealthController({
      db: { query: dbQuery } as unknown as Database,
      storage: { checkConnection: storageCheck } as unknown as StorageClient,
      getQueue,
      logger: createLoggerMock(),
      getVersion: () => "live-sha-123",
    });

    const response = createResponseMock();
    controller.live({} as Request, response.res);

    expect(response.getStatus()).toBe(200);
    expect(response.getBody().status).toBe("ok");
    expect(response.getBody().version).toBe("live-sha-123");
    expect(typeof response.getBody().uptime).toBe("number");
    expect(typeof response.getBody().timestamp).toBe("number");
    expect(dbQuery).not.toHaveBeenCalled();
    expect(storageCheck).not.toHaveBeenCalled();
    expect(getQueue).not.toHaveBeenCalled();
  });

  it("returns 200 OK with APP_VERSION when db, storage, and queue are connected", async () => {
    const controller = new HealthController({
      db: { query: mock(async () => ({ rows: [{ "?column?": 1 }] })) } as unknown as Database,
      storage: { checkConnection: mock(async () => true) } as unknown as StorageClient,
      getQueue: async () =>
        ({
          channel: { checkConnection: mock(async () => true) },
        }) as unknown as QueueConnection,
      logger: createLoggerMock(),
      getVersion: () => "abc1234",
    });

    const response = createResponseMock();
    await controller.handle({} as Request, response.res);

    expect(response.getStatus()).toBe(200);
    expect(response.getBody().message).toBe("OK");
    expect(response.getBody().version).toBe("abc1234");
    expect(response.getBody().db).toBe("connected");
    expect(response.getBody().storage).toBe("connected");
    expect(response.getBody().queue).toBe("connected");
  });

  it("returns 503 DEGRADED with APP_VERSION when any dependency fails", async () => {
    const logger = createLoggerMock();
    const controller = new HealthController({
      db: { query: mock(async () => ({ rows: [] })) } as unknown as Database,
      storage: { checkConnection: mock(async () => false) } as unknown as StorageClient,
      getQueue: async () =>
        ({
          channel: { checkConnection: mock(async () => true) },
        }) as unknown as QueueConnection,
      logger,
      getVersion: () => "abc1234",
    });

    const response = createResponseMock();
    await controller.handle({} as Request, response.res);

    expect(response.getStatus()).toBe(503);
    expect(response.getBody().message).toBe("DEGRADED");
    expect(response.getBody().version).toBe("abc1234");
    expect(response.getBody().storage).toBe("disconnected");
  });
});
