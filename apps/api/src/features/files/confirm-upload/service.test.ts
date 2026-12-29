import { describe, expect, it, mock } from "bun:test";
import { FileStatus } from "@health-vitals/contracts";
import type { Database, Logger, QueueChannel } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import { ConfirmUploadService } from "./service.ts";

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

function createDbMock(options?: {
  fileRow?: { id: string; user_id: string; object_key: string; status: string } | null;
  revertError?: Error;
}) {
  const txQueries: Array<{ sql: string; params?: unknown[] }> = [];
  const poolQueries: Array<{ sql: string; params?: unknown[] }> = [];
  const release = mock(() => {});

  const client = {
    query: mock(async (sql: string, params?: unknown[]) => {
      txQueries.push({ sql: sql.trim(), params });
      if (sql.includes("SELECT id, user_id, object_key, status")) {
        return {
          rows: options?.fileRow ? [options.fileRow] : [],
          rowCount: options?.fileRow ? 1 : 0,
        };
      }
      return { rows: [], rowCount: 1 };
    }),
    release,
  };

  const db = {
    connect: mock(async () => client),
    query: mock(async (sql: string, params?: unknown[]) => {
      poolQueries.push({ sql: sql.trim(), params });
      if (options?.revertError) {
        throw options.revertError;
      }
      return { rows: [], rowCount: 1 };
    }),
  } as unknown as Database;

  return { db, txQueries, poolQueries, release };
}

describe("ConfirmUploadService", () => {
  const fileRow = {
    id: "11111111-1111-4111-8111-111111111111",
    user_id: "22222222-2222-4222-8222-222222222222",
    object_key: "22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111.pdf",
    status: FileStatus.CREATED,
  };

  it("transitions CREATED to QUEUED, publishes job, and returns QUEUED", async () => {
    const { db, txQueries, poolQueries, release } = createDbMock({ fileRow });
    const sentPayloads: string[] = [];
    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock((_queue: string, content: Buffer) => {
        sentPayloads.push(content.toString());
        return true;
      }),
    } as unknown as QueueChannel;

    const service = new ConfirmUploadService(db, createLoggerMock(), async () => channel);
    const result = await service.execute(fileRow.user_id, fileRow.id);

    expect(result).toEqual({
      file_id: fileRow.id,
      status: FileStatus.QUEUED,
    });
    expect(txQueries.some((q) => q.sql === "COMMIT")).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
    expect(poolQueries).toHaveLength(0);
    expect(sentPayloads).toHaveLength(1);
    expect(JSON.parse(sentPayloads[0]).file_id).toBe(fileRow.id);
  });

  it("retries once with a fresh channel on transient RabbitMQ publish failure", async () => {
    const { db, poolQueries } = createDbMock({ fileRow });
    const logger = createLoggerMock();
    let channelAttempts = 0;

    const staleChannel = {
      assertQueue: mock(async () => {
        throw new Error("Channel closed");
      }),
      sendToQueue: mock(() => false),
    } as unknown as QueueChannel;

    const freshChannel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock(() => true),
    } as unknown as QueueChannel;

    const getQueueChannel = mock(async () => {
      channelAttempts++;
      return channelAttempts === 1 ? staleChannel : freshChannel;
    });

    const service = new ConfirmUploadService(db, logger, getQueueChannel);
    const result = await service.execute(fileRow.user_id, fileRow.id);

    expect(result).toEqual({
      file_id: fileRow.id,
      status: FileStatus.QUEUED,
    });
    expect(getQueueChannel).toHaveBeenCalledTimes(2);
    expect(freshChannel.sendToQueue).toHaveBeenCalledTimes(1);
    expect(poolQueries).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("reverts file status to CREATED with guarded UPDATE and throws 503 on persistent publish failure", async () => {
    const { db, poolQueries } = createDbMock({ fileRow });
    const logger = createLoggerMock();

    const failingChannel = {
      assertQueue: mock(async () => {
        throw new Error("Broker unreachable");
      }),
      sendToQueue: mock(() => false),
    } as unknown as QueueChannel;

    const getQueueChannel = mock(async () => failingChannel);
    const service = new ConfirmUploadService(db, logger, getQueueChannel);

    let caught: unknown;
    try {
      await service.execute(fileRow.user_id, fileRow.id);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(503);
    expect(getQueueChannel).toHaveBeenCalledTimes(2);
    expect(poolQueries).toHaveLength(1);
    expect(poolQueries[0]?.sql).toContain("SET status = $1, enqueued_at = NULL");
    expect(poolQueries[0]?.sql).toContain("AND status = $3");
    expect(poolQueries[0]?.sql).toContain("AND processing_attempt_id IS NULL");
    expect(poolQueries[0]?.params).toEqual([FileStatus.CREATED, fileRow.id, FileStatus.QUEUED]);
  });

  it("still throws 503 and logs rollback error if reverting CREATED fails after publish failure", async () => {
    const { db } = createDbMock({
      fileRow,
      revertError: new Error("DB connection lost"),
    });
    const logger = createLoggerMock();

    const getQueueChannel = mock(async () => {
      throw new Error("AMQP connect refused");
    });

    const service = new ConfirmUploadService(db, logger, getQueueChannel);

    let caught: unknown;
    try {
      await service.execute(fileRow.user_id, fileRow.id);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(503);
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it("forwards a valid correlationId to the published job payload and child logger", async () => {
    const { db } = createDbMock({ fileRow });
    const childLogger = createLoggerMock();
    const baseLogger = createLoggerMock();
    (baseLogger.child as ReturnType<typeof mock>).mockImplementation(() => childLogger);

    const sentPayloads: string[] = [];
    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock((_queue: string, content: Buffer) => {
        sentPayloads.push(content.toString());
        return true;
      }),
    } as unknown as QueueChannel;

    const service = new ConfirmUploadService(db, baseLogger, async () => channel);
    const correlationId = "req-corr-123.abc";
    const result = await service.execute(
      fileRow.user_id,
      fileRow.id,
      undefined,
      undefined,
      correlationId,
    );

    expect(result).toEqual({
      file_id: fileRow.id,
      status: FileStatus.QUEUED,
    });
    expect(baseLogger.child).toHaveBeenCalledWith({ requestId: correlationId });
    expect(childLogger.info).toHaveBeenCalledTimes(2);
    expect(baseLogger.info).not.toHaveBeenCalled();
    expect(sentPayloads).toHaveLength(1);
    expect(JSON.parse(sentPayloads[0])).toMatchObject({
      file_id: fileRow.id,
      correlation_id: correlationId,
    });
  });

  it("omits correlation_id when omitted or invalid (backward-compatible v1 payload)", async () => {
    for (const badOrMissing of [undefined, "invalid id!", "a".repeat(129)]) {
      const { db } = createDbMock({ fileRow });
      const baseLogger = createLoggerMock();
      const sentPayloads: string[] = [];
      const channel = {
        assertQueue: mock(async () => {}),
        sendToQueue: mock((_queue: string, content: Buffer) => {
          sentPayloads.push(content.toString());
          return true;
        }),
      } as unknown as QueueChannel;

      const service = new ConfirmUploadService(db, baseLogger, async () => channel);
      await service.execute(fileRow.user_id, fileRow.id, undefined, undefined, badOrMissing);

      expect(baseLogger.child).not.toHaveBeenCalled();
      const published = JSON.parse(sentPayloads[0]) as Record<string, unknown>;
      expect("correlation_id" in published).toBe(false);
    }
  });

  it("rolls back transaction and rejects with 404/400 for missing, unowned, or non-CREATED files", async () => {
    const getQueueChannel = mock(async () => ({}) as QueueChannel);

    // Not found
    const missing = createDbMock({ fileRow: null });
    const missingService = new ConfirmUploadService(
      missing.db,
      createLoggerMock(),
      getQueueChannel,
    );
    await expect(missingService.execute(fileRow.user_id, fileRow.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(missing.txQueries.some((q) => q.sql === "ROLLBACK")).toBe(true);

    // Wrong owner
    const unowned = createDbMock({ fileRow: { ...fileRow, user_id: "other-user" } });
    const unownedService = new ConfirmUploadService(
      unowned.db,
      createLoggerMock(),
      getQueueChannel,
    );
    await expect(unownedService.execute(fileRow.user_id, fileRow.id)).rejects.toMatchObject({
      statusCode: 404,
    });

    // Already QUEUED
    const alreadyQueued = createDbMock({ fileRow: { ...fileRow, status: FileStatus.QUEUED } });
    const queuedService = new ConfirmUploadService(
      alreadyQueued.db,
      createLoggerMock(),
      getQueueChannel,
    );
    await expect(queuedService.execute(fileRow.user_id, fileRow.id)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(getQueueChannel).not.toHaveBeenCalled();
  });
});
