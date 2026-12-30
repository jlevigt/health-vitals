import { describe, expect, it, mock } from "bun:test";
import { ErrorCode, FileStatus } from "@health-vitals/contracts";
import { AppError, type Database, type Logger, type QueueChannel } from "@health-vitals/platform";
import { BulkReprocessFilesService } from "./service.ts";

interface MockLockedRow {
  id: string;
  object_key: string;
  status: string;
  has_active_lease: boolean;
}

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

function createDbMock(lockedRows: MockLockedRow[]) {
  const txQueries: Array<{ sql: string; params?: unknown[] }> = [];
  const poolQueries: Array<{ sql: string; params?: unknown[] }> = [];
  const release = mock(() => {});

  const client = {
    query: mock(async (sql: string, params?: unknown[]) => {
      txQueries.push({ sql: sql.trim(), params });
      if (sql.includes("FOR UPDATE")) {
        return { rows: lockedRows, rowCount: lockedRows.length };
      }
      return { rows: [], rowCount: 1 };
    }),
    release,
  };

  const db = {
    connect: mock(async () => client),
    query: mock(async (sql: string, params?: unknown[]) => {
      poolQueries.push({ sql: sql.trim(), params });
      return { rows: [], rowCount: 1 };
    }),
  } as unknown as Database;

  return { db, txQueries, poolQueries, release };
}

describe("BulkReprocessFilesService", () => {
  const idSucceeded = "11111111-1111-4111-8111-111111111111";
  const idCreated = "22222222-2222-4222-8222-222222222222";
  const idActiveLease = "33333333-3333-4333-8333-333333333333";
  const idExpiredLease = "44444444-4444-4444-8444-444444444444";
  const idOtherUser = "55555555-5555-4555-8555-555555555555";

  it("skips CREATED, active-lease PROCESSING, and unowned rows while resetting and queueing eligible files", async () => {
    const { db, txQueries, release } = createDbMock([
      {
        id: idSucceeded,
        object_key: "user-1/succeeded.pdf",
        status: FileStatus.SUCCEEDED,
        has_active_lease: false,
      },
      {
        id: idCreated,
        object_key: "user-1/created.pdf",
        status: FileStatus.CREATED,
        has_active_lease: false,
      },
      {
        id: idActiveLease,
        object_key: "user-1/active.pdf",
        status: FileStatus.PROCESSING,
        has_active_lease: true,
      },
      {
        id: idExpiredLease,
        object_key: "user-1/expired.pdf",
        status: FileStatus.PROCESSING,
        has_active_lease: false,
      },
    ]);

    const sentPayloads: Array<Record<string, unknown>> = [];
    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock((_queue: string, content: Buffer) => {
        sentPayloads.push(JSON.parse(content.toString()) as Record<string, unknown>);
        return true;
      }),
    } as unknown as QueueChannel;

    const childLogger = createLoggerMock();
    const baseLogger = createLoggerMock();
    (baseLogger.child as ReturnType<typeof mock>).mockImplementation(() => childLogger);

    const service = new BulkReprocessFilesService(db, baseLogger, async () => channel);
    const result = await service.execute(
      "user-1",
      [idSucceeded, idCreated, idActiveLease, idExpiredLease, idOtherUser],
      "req-corr-bulk-1",
    );

    expect(result).toEqual({
      queued_ids: [idSucceeded, idExpiredLease],
      skipped_ids: [idCreated, idActiveLease, idOtherUser],
    });
    expect(release).toHaveBeenCalledTimes(1);

    const selectQuery = txQueries.find((q) => q.sql.includes("FOR UPDATE"));
    expect(selectQuery?.sql).toContain("WHERE id = ANY($1::uuid[]) AND user_id = $2");
    expect(selectQuery?.sql).toContain("processing_lease_expires_at > now()");

    const deleteReports = txQueries.find((q) => q.sql.includes("DELETE FROM reports"));
    expect(deleteReports?.params).toEqual([[idSucceeded, idExpiredLease]]);

    const resetFiles = txQueries.find((q) => q.sql.includes("UPDATE files"));
    expect(resetFiles?.sql).toContain("processing_attempts = 0");
    expect(resetFiles?.sql).toContain("processing_attempt_id = NULL");
    expect(resetFiles?.sql).toContain("processing_lease_expires_at = NULL");
    expect(resetFiles?.sql).toContain("error_code = NULL");
    expect(resetFiles?.sql).toContain("processed_at = NULL");
    expect(resetFiles?.sql).toContain("enqueued_at = now()");
    expect(resetFiles?.params).toEqual([
      FileStatus.QUEUED,
      [idSucceeded, idExpiredLease],
      "user-1",
    ]);

    expect(txQueries.some((q) => q.sql === "COMMIT")).toBe(true);
    expect(sentPayloads).toHaveLength(2);
    expect(sentPayloads[0]).toMatchObject({
      file_id: idSucceeded,
      object_key: "user-1/succeeded.pdf",
      user_id: "user-1",
      correlation_id: "req-corr-bulk-1",
    });
    expect(sentPayloads[1]).toMatchObject({
      file_id: idExpiredLease,
      correlation_id: "req-corr-bulk-1",
    });
  });

  it("does not delete reports or publish jobs when all requested files are skipped", async () => {
    const { db, txQueries } = createDbMock([
      {
        id: idCreated,
        object_key: "user-1/created.pdf",
        status: FileStatus.CREATED,
        has_active_lease: false,
      },
    ]);
    const getQueueChannel = mock(async () => ({}) as QueueChannel);

    const service = new BulkReprocessFilesService(db, createLoggerMock(), getQueueChannel);
    const result = await service.execute("user-1", [idCreated, idOtherUser]);

    expect(result).toEqual({
      queued_ids: [],
      skipped_ids: [idCreated, idOtherUser],
    });
    expect(txQueries.some((q) => q.sql.includes("DELETE FROM reports"))).toBe(false);
    expect(txQueries.some((q) => q.sql.includes("UPDATE files"))).toBe(false);
    expect(txQueries.some((q) => q.sql === "COMMIT")).toBe(true);
    expect(getQueueChannel).not.toHaveBeenCalled();
  });

  it("omits invalid correlation_id values from published payloads", async () => {
    const { db } = createDbMock([
      {
        id: idSucceeded,
        object_key: "user-1/succeeded.pdf",
        status: FileStatus.FAILED_TERMINAL,
        has_active_lease: false,
      },
    ]);
    const sentPayloads: Array<Record<string, unknown>> = [];
    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock((_queue: string, content: Buffer) => {
        sentPayloads.push(JSON.parse(content.toString()) as Record<string, unknown>);
        return true;
      }),
    } as unknown as QueueChannel;

    const service = new BulkReprocessFilesService(db, createLoggerMock(), async () => channel);
    await service.execute("user-1", [idSucceeded], "invalid correlation id!");

    expect(sentPayloads).toHaveLength(1);
    expect("correlation_id" in sentPayloads[0]).toBe(false);
  });

  it("marks failed publishes as FAILED_RETRYABLE and throws 503 when all publishes fail", async () => {
    const { db, poolQueries } = createDbMock([
      {
        id: idSucceeded,
        object_key: "user-1/succeeded.pdf",
        status: FileStatus.SUCCEEDED,
        has_active_lease: false,
      },
    ]);
    const failingChannel = {
      assertQueue: mock(async () => {
        throw new Error("Broker unreachable");
      }),
      sendToQueue: mock(() => false),
    } as unknown as QueueChannel;

    const service = new BulkReprocessFilesService(
      db,
      createLoggerMock(),
      async () => failingChannel,
    );

    let caught: unknown;
    try {
      await service.execute("user-1", [idSucceeded]);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(503);
    expect((caught as AppError).code).toBe(ErrorCode.UPLOAD_ENQUEUE_FAILED);
    expect(poolQueries).toHaveLength(1);
    expect(poolQueries[0]?.params).toEqual([
      FileStatus.FAILED_RETRYABLE,
      ErrorCode.UPLOAD_ENQUEUE_FAILED,
      idSucceeded,
      FileStatus.QUEUED,
    ]);
  });

  it("returns partial queued_ids and moves failed publishes into skipped_ids", async () => {
    const { db, poolQueries } = createDbMock([
      {
        id: idSucceeded,
        object_key: "user-1/ok.pdf",
        status: FileStatus.SUCCEEDED,
        has_active_lease: false,
      },
      {
        id: idExpiredLease,
        object_key: "user-1/fail.pdf",
        status: FileStatus.FAILED_RETRYABLE,
        has_active_lease: false,
      },
    ]);
    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock((_queue: string, content: Buffer) => {
        const payload = JSON.parse(content.toString()) as { file_id: string };
        if (payload.file_id === idExpiredLease) {
          throw new Error("Publish rejected");
        }
        return true;
      }),
    } as unknown as QueueChannel;

    const service = new BulkReprocessFilesService(db, createLoggerMock(), async () => channel);
    const result = await service.execute("user-1", [idSucceeded, idExpiredLease, idOtherUser]);

    expect(result).toEqual({
      queued_ids: [idSucceeded],
      skipped_ids: [idOtherUser, idExpiredLease],
    });
    expect(poolQueries).toHaveLength(1);
    expect(poolQueries[0]?.params?.[2]).toBe(idExpiredLease);
  });
});
