import { describe, expect, it, mock } from "bun:test";
import { FileStatus } from "@health-vitals/contracts";
import type { Database, Logger, QueueChannel } from "@health-vitals/platform";
import { MAX_PROCESSING_ATTEMPTS } from "./consumers/ai-extraction/handler.ts";
import { recoverStaleAndOrphanedJobs } from "./recovery.ts";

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
      hasRemainingPendingWork: true,
    });
  });
});
