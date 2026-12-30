import { describe, expect, it, mock } from "bun:test";
import { FileStatus } from "@health-vitals/contracts";
import type { Database, Logger, QueueChannel, StorageClient } from "@health-vitals/platform";
import { MAX_PROCESSING_ATTEMPTS } from "./consumers/ai-extraction/handler.ts";
import { cleanupAbandonedUploads, recoverStaleAndOrphanedJobs } from "./recovery.ts";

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

describe("recoverStaleAndOrphanedJobs", () => {
  it("requeues expired leases under max attempts, terminates exhausted leases, and republishes orphaned QUEUED rows", async () => {
    const executedQueries: Array<{ sql: string; params?: unknown[] }> = [];
    let connectCall = 0;

    const db = {
      connect: mock(async () => {
        connectCall++;
        const clientIndex = connectCall;
        return {
          query: mock(async (sql: string, params?: unknown[]) => {
            executedQueries.push({ sql, params });
            if (clientIndex === 1 && sql.includes("processing_lease_expires_at < now()")) {
              return {
                rows: [
                  {
                    id: "file-retry",
                    object_key: "u1/file-retry.pdf",
                    user_id: "u1",
                    processing_attempts: 1,
                  },
                  {
                    id: "file-exhausted",
                    object_key: "u1/file-exhausted.pdf",
                    user_id: "u1",
                    processing_attempts: MAX_PROCESSING_ATTEMPTS,
                  },
                ],
              };
            }
            if (clientIndex === 2 && sql.includes("enqueued_at < now()")) {
              return {
                rows: [
                  {
                    id: "file-orphan",
                    object_key: "u2/file-orphan.pdf",
                    user_id: "u2",
                  },
                ],
              };
            }
            return { rows: [] };
          }),
          release: mock(() => {}),
        };
      }),
    } as unknown as Database;

    const sentPayloads: string[] = [];
    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock((_queue: string, content: Buffer) => {
        sentPayloads.push(content.toString());
        return true;
      }),
    } as unknown as QueueChannel;

    const result = await recoverStaleAndOrphanedJobs(db, channel, createLoggerMock());

    expect(result).toEqual({
      requeuedExpiredLeases: 1,
      terminatedExhausted: 1,
      republishedOrphanedQueued: 1,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: true,
    });

    // Exhausted file marked FAILED_TERMINAL with MAX_ATTEMPTS_EXCEEDED
    const exhaustedUpdate = executedQueries.find(
      (q) => q.params?.[0] === FileStatus.FAILED_TERMINAL && q.params?.[2] === "file-exhausted",
    );
    expect(exhaustedUpdate).toBeDefined();

    // Retryable expired lease + orphaned QUEUED row were both published
    expect(sentPayloads).toHaveLength(2);
    expect(sentPayloads.map((p) => JSON.parse(p).file_id)).toEqual(["file-retry", "file-orphan"]);
  });

  it("returns hasRemainingPendingWork=false when no expired, orphaned, or active rows exist", async () => {
    const db = {
      connect: mock(async () => ({
        query: mock(async (sql: string) => {
          if (sql.includes("AS has_pending")) {
            return { rows: [{ has_pending: false }] };
          }
          return { rows: [] };
        }),
        release: mock(() => {}),
      })),
    } as unknown as Database;

    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock(() => true),
    } as unknown as QueueChannel;

    const result = await recoverStaleAndOrphanedJobs(db, channel, createLoggerMock());

    expect(result).toEqual({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: false,
    });
    expect(channel.sendToQueue).not.toHaveBeenCalled();
  });

  it("returns hasRemainingPendingWork=true when an unexpired PROCESSING or fresh QUEUED row exists", async () => {
    const db = {
      connect: mock(async () => ({
        query: mock(async (sql: string) => {
          if (sql.includes("AS has_pending")) {
            return { rows: [{ has_pending: true }] };
          }
          return { rows: [] };
        }),
        release: mock(() => {}),
      })),
    } as unknown as Database;

    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock(() => true),
    } as unknown as QueueChannel;

    const result = await recoverStaleAndOrphanedJobs(db, channel, createLoggerMock());

    expect(result).toEqual({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 0,
      hasRemainingPendingWork: true,
    });
  });

  it("sweeps abandoned CREATED uploads when storage is provided without affecting hasRemainingPendingWork", async () => {
    let connectCall = 0;
    const db = {
      connect: mock(async () => {
        connectCall++;
        const clientIndex = connectCall;
        return {
          query: mock(async (sql: string) => {
            if (sql.includes("AS has_pending")) {
              return { rows: [{ has_pending: false }] };
            }
            if (clientIndex === 3 && sql.includes("created_at < now()")) {
              return {
                rows: [{ id: "abandoned-1", object_key: "u1/abandoned-1.pdf", user_id: "u1" }],
              };
            }
            return { rows: [] };
          }),
          release: mock(() => {}),
        };
      }),
    } as unknown as Database;

    const channel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock(() => true),
    } as unknown as QueueChannel;

    const deleteFile = mock(async () => {});
    const storage = { deleteFile } as unknown as StorageClient;

    const result = await recoverStaleAndOrphanedJobs(db, channel, createLoggerMock(), {
      storage,
      uploadsBucket: "custom-uploads",
      abandonedUploadTtlMinutes: 90,
    });

    expect(result).toEqual({
      requeuedExpiredLeases: 0,
      terminatedExhausted: 0,
      republishedOrphanedQueued: 0,
      cleanedAbandonedUploads: 1,
      hasRemainingPendingWork: false,
    });
    expect(deleteFile).toHaveBeenCalledWith("custom-uploads", "u1/abandoned-1.pdf");
  });
});

describe("cleanupAbandonedUploads", () => {
  it("locks and deletes stale CREATED rows first, then deletes S3 objects tolerating missing objects with logger.warn", async () => {
    const executed: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: mock(async (sql: string, params?: unknown[]) => {
        executed.push({ sql, params });
        if (sql.includes("FOR UPDATE SKIP LOCKED")) {
          return {
            rows: [
              { id: "stale-1", object_key: "u1/stale-1.pdf", user_id: "u1" },
              { id: "stale-missing", object_key: "u2/stale-missing.pdf", user_id: "u2" },
              { id: "stale-err", object_key: "u3/stale-err.pdf", user_id: "u3" },
            ],
          };
        }
        return { rows: [] };
      }),
      release: mock(() => {}),
    };
    const db = { connect: mock(async () => client) } as unknown as Database;

    const deleteFile = mock(async (_bucket: string, key: string) => {
      if (key === "u2/stale-missing.pdf") {
        const err = new Error("The specified key does not exist.");
        err.name = "NoSuchKey";
        throw err;
      }
      if (key === "u3/stale-err.pdf") {
        throw new Error("Transient S3 timeout");
      }
    });
    const storage = { deleteFile } as unknown as StorageClient;
    const logger = createLoggerMock();

    const cleaned = await cleanupAbandonedUploads(db, storage, "lab-reports", logger);

    expect(cleaned).toBe(3);
    expect(executed[0]?.sql).toBe("BEGIN");
    expect(executed[1]?.sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(executed[1]?.params).toEqual([FileStatus.CREATED, 60, 20]);
    expect(executed[2]).toEqual({
      sql: "DELETE FROM files WHERE id = $1 AND status = $2",
      params: ["stale-1", FileStatus.CREATED],
    });
    expect(executed[5]?.sql).toBe("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);

    expect(deleteFile).toHaveBeenCalledTimes(3);
    expect(logger.warn).toHaveBeenCalledTimes(2);
    const warnCalls = (logger.warn as unknown as ReturnType<typeof mock>).mock.calls;
    expect(warnCalls[0]?.[0]).toContain("already missing");
    expect(warnCalls[1]?.[0]).toContain("object removal from storage failed");
  });

  it("rolls back and releases client if deleting stale rows fails", async () => {
    const executedSql: string[] = [];
    const client = {
      query: mock(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes("FOR UPDATE SKIP LOCKED")) {
          return { rows: [{ id: "stale-1", object_key: "u1/stale-1.pdf", user_id: "u1" }] };
        }
        if (sql.startsWith("DELETE FROM files")) {
          throw new Error("DB write failure");
        }
        return { rows: [] };
      }),
      release: mock(() => {}),
    };
    const db = { connect: mock(async () => client) } as unknown as Database;
    const deleteFile = mock(async () => {});
    const storage = { deleteFile } as unknown as StorageClient;

    let caught: unknown;
    try {
      await cleanupAbandonedUploads(db, storage, "lab-reports", createLoggerMock());
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(executedSql).toContain("ROLLBACK");
    expect(deleteFile).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
