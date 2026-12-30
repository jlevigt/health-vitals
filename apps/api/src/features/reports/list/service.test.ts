import { describe, expect, it, mock } from "bun:test";
import { decodeCursor, ErrorCode, encodeCursor } from "@health-vitals/contracts";
import { AppError, type Database } from "@health-vitals/platform";
import type { Request, Response } from "express";
import { z } from "zod";
import { ListReportsController } from "./controller.ts";
import { ListReportsService } from "./service.ts";

describe("ListReportsService & ListReportsController", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const reportA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const reportB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const fileA = "22222222-2222-4222-8222-222222222222";
  const fileB = "33333333-3333-4333-8333-333333333333";

  it("paginates reports with limit + 1 fetch and tie-break ordering by r.id DESC", async () => {
    const query = mock(async () => ({
      rows: [
        {
          id: reportA,
          file_id: fileA,
          collection_date: new Date("2026-12-01T00:00:00.000Z"),
          lab_name: "Lab A",
          file_name: "a.pdf",
          observations_count: "5",
          created_at: new Date("2026-12-01T10:00:00.000Z"),
          cursor_created_at: "2026-12-01T10:00:00.999999Z",
        },
        {
          id: reportB,
          file_id: fileB,
          collection_date: "2026-11-30",
          lab_name: null,
          file_name: "b.pdf",
          observations_count: "3",
          created_at: new Date("2026-11-30T10:00:00.000Z"),
          cursor_created_at: "2026-11-30T10:00:00.123456Z",
        },
      ],
    }));
    const db = { query } as unknown as Database;
    const service = new ListReportsService(db);

    const result = await service.execute(userId, { limit: 1 });

    expect(result.has_more).toBe(true);
    expect(result.reports).toEqual([
      {
        id: reportA,
        file_id: fileA,
        fileName: "a.pdf",
        date: "2026-12-01",
        lab_name: "Lab A",
        observationsCount: 5,
      },
    ]);
    const decoded = decodeCursor(
      result.next_cursor as string,
      z.object({ created_at: z.string(), id: z.string().uuid() }),
    );
    expect(decoded).toEqual({
      created_at: "2026-12-01T10:00:00.999999Z",
      id: reportA,
    });

    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("ORDER BY r.created_at DESC, r.id DESC");
    expect(sql).toContain("LIMIT $2");
    expect(params).toEqual([userId, 2]);
  });

  it("applies keyset tuple predicate when cursor is provided", async () => {
    const query = mock(async () => ({ rows: [] }));
    const db = { query } as unknown as Database;
    const service = new ListReportsService(db);
    const cursor = encodeCursor({
      created_at: "2026-12-01T10:00:00.999999Z",
      id: reportA,
    });

    const result = await service.execute(userId, { cursor });

    expect(result).toEqual({ reports: [], next_cursor: null, has_more: false });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("AND (r.created_at, r.id) < ($2::timestamptz, $3::uuid)");
    expect(params).toEqual([userId, "2026-12-01T10:00:00.999999Z", reportA, 51]);
  });

  it("rejects malformed cursor with 400 VALIDATION_ERROR", async () => {
    const query = mock(async () => ({ rows: [] }));
    const db = { query } as unknown as Database;
    const service = new ListReportsService(db);

    let caught: unknown;
    try {
      await service.execute(userId, { cursor: "bad cursor" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
    expect((caught as AppError).code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(query).not.toHaveBeenCalled();
  });

  it("controller validates query params and forwards parsed pagination options", async () => {
    const execute = mock(async () => ({ reports: [], next_cursor: null, has_more: false }));
    const controller = new ListReportsController({ execute });
    const res = {
      status: mock(() => res),
      json: mock(() => res),
    } as unknown as Response;

    await controller.handle(
      { user: { id: userId }, query: { limit: "20", cursor: "abc" } } as unknown as Request,
      res,
    );
    expect(execute).toHaveBeenCalledWith(userId, { limit: 20, cursor: "abc" });

    let caught: unknown;
    try {
      await controller.handle(
        { user: { id: userId }, query: { limit: "999" } } as unknown as Request,
        res,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
  });
});
