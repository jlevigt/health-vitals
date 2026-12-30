import { describe, expect, it, mock } from "bun:test";
import { decodeCursor, ErrorCode, encodeCursor } from "@health-vitals/contracts";
import { AppError, type Database, type Logger } from "@health-vitals/platform";
import { z } from "zod";
import { ListFilesService } from "./service.ts";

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

describe("ListFilesService", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const fileA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const fileB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const fileC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  it("uses default limit 50 with limit + 1 fetch and tie-breaks ordering by id DESC", async () => {
    const query = mock(async () => ({
      rows: [
        {
          id: fileA,
          original_filename: "a.pdf",
          status: "SUCCEEDED",
          created_at: new Date("2026-12-01T10:00:00.000Z"),
          cursor_created_at: "2026-12-01T10:00:00.123456Z",
          processed_at: new Date("2026-12-01T10:01:00.000Z"),
        },
      ],
    }));
    const db = { query } as unknown as Database;
    const service = new ListFilesService(db, createLoggerMock());

    const result = await service.execute(userId);

    expect(result.has_more).toBe(false);
    expect(result.next_cursor).toBeNull();
    expect(result.files).toHaveLength(1);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("ORDER BY created_at DESC, id DESC LIMIT $2");
    expect(params).toEqual([userId, 51]);
  });

  it("returns has_more=true and microsecond-precision next_cursor when limit + 1 rows are fetched", async () => {
    const query = mock(async () => ({
      rows: [
        {
          id: fileA,
          original_filename: "a.pdf",
          status: "SUCCEEDED",
          created_at: new Date("2026-12-01T10:00:00.000Z"),
          cursor_created_at: "2026-12-01T10:00:00.654321Z",
          processed_at: null,
        },
        {
          id: fileB,
          original_filename: "b.pdf",
          status: "QUEUED",
          created_at: new Date("2026-12-01T10:00:00.000Z"),
          cursor_created_at: "2026-12-01T10:00:00.123456Z",
          processed_at: null,
        },
        {
          id: fileC,
          original_filename: "c.pdf",
          status: "CREATED",
          created_at: new Date("2026-12-01T09:00:00.000Z"),
          cursor_created_at: "2026-12-01T09:00:00.000000Z",
          processed_at: null,
        },
      ],
    }));
    const db = { query } as unknown as Database;
    const service = new ListFilesService(db, createLoggerMock());

    const result = await service.execute(userId, { limit: 2, status: "SUCCEEDED" });

    expect(result.has_more).toBe(true);
    expect(result.files).toHaveLength(2);
    expect(result.next_cursor).toBeTruthy();

    const decoded = decodeCursor(
      result.next_cursor as string,
      z.object({ created_at: z.string(), id: z.string().uuid() }),
    );
    expect(decoded).toEqual({
      created_at: "2026-12-01T10:00:00.123456Z",
      id: fileB,
    });

    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("AND status = $2");
    expect(sql).toContain("LIMIT $3");
    expect(params).toEqual([userId, "SUCCEEDED", 3]);
  });

  it("applies keyset tuple predicate when a valid cursor is supplied", async () => {
    const query = mock(async () => ({ rows: [] }));
    const db = { query } as unknown as Database;
    const service = new ListFilesService(db, createLoggerMock());
    const cursor = encodeCursor({
      created_at: "2026-12-01T10:00:00.123456Z",
      id: fileB,
    });

    const result = await service.execute(userId, { limit: 10, cursor });

    expect(result).toEqual({ files: [], next_cursor: null, has_more: false });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("AND (created_at, id) < ($2::timestamptz, $3::uuid)");
    expect(params).toEqual([userId, "2026-12-01T10:00:00.123456Z", fileB, 11]);
  });

  it("throws 400 VALIDATION_ERROR for malformed cursor without querying the DB", async () => {
    const query = mock(async () => ({ rows: [] }));
    const db = { query } as unknown as Database;
    const service = new ListFilesService(db, createLoggerMock());

    let caught: unknown;
    try {
      await service.execute(userId, { cursor: "not-a-valid-cursor!!!" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
    expect((caught as AppError).code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(query).not.toHaveBeenCalled();
  });
});
