import { describe, expect, it, mock } from "bun:test";
import { decodeCursor, ErrorCode, encodeCursor } from "@health-vitals/contracts";
import { AppError, type Database } from "@health-vitals/platform";
import type { Request, Response } from "express";
import { z } from "zod";
import { ListReportObservationsController } from "./controller.ts";
import { ListReportObservationsService } from "./service.ts";

describe("ListReportObservationsService & Controller", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const reportId = "22222222-2222-4222-8222-222222222222";
  const obsA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const obsB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("paginates observations with NULL-safe category keyset ordering tie-broken by o.id ASC", async () => {
    const query = mock(async (sql: string) => {
      if (sql.includes("FROM reports r")) {
        return { rowCount: 1, rows: [{ id: reportId }] };
      }
      return {
        rowCount: 2,
        rows: [
          {
            id: obsA,
            category: null,
            cursor_category: "",
            canonical_name: "albumin",
            raw_name: "Albumin",
            raw_value: "4.2",
            raw_unit: "g/dL",
            normalized_value: "4.2",
            base_unit: "g/dL",
            reference_low: "3.4",
            reference_high: "5.4",
          },
          {
            id: obsB,
            category: "lipid_panel",
            cursor_category: "lipid_panel",
            canonical_name: "ldl_cholesterol",
            raw_name: "LDL",
            raw_value: "140",
            raw_unit: "mg/dL",
            normalized_value: "140",
            base_unit: "mg/dL",
            reference_low: "0",
            reference_high: "100",
          },
        ],
      };
    });
    const db = { query } as unknown as Database;
    const service = new ListReportObservationsService(db);

    const result = await service.execute(userId, reportId, { limit: 1 });

    expect(result.has_more).toBe(true);
    expect(result.observations).toEqual([
      {
        id: obsA,
        name: "Albumin",
        value: "4.2",
        unit: "g/dL",
        category: "other",
        interpretation: "Normal",
        reference_low: 3.4,
        reference_high: 5.4,
      },
    ]);
    const decoded = decodeCursor(
      result.next_cursor as string,
      z.object({ category: z.string(), canonical_name: z.string(), id: z.string().uuid() }),
    );
    expect(decoded).toEqual({
      category: "",
      canonical_name: "albumin",
      id: obsA,
    });

    const [obsSql, obsParams] = query.mock.calls[1] as unknown as [string, unknown[]];
    expect(obsSql).toContain("ORDER BY COALESCE(oc.code, '') ASC, od.canonical_name ASC, o.id ASC");
    expect(obsParams).toEqual([reportId, 2]);
  });

  it("applies NULL-safe tuple predicate when a valid cursor is passed", async () => {
    const query = mock(async (sql: string) => {
      if (sql.includes("FROM reports r")) {
        return { rowCount: 1, rows: [{ id: reportId }] };
      }
      return { rowCount: 0, rows: [] };
    });
    const db = { query } as unknown as Database;
    const service = new ListReportObservationsService(db);
    const cursor = encodeCursor({
      category: "",
      canonical_name: "albumin",
      id: obsA,
    });

    const result = await service.execute(userId, reportId, { cursor, limit: 25 });

    expect(result).toEqual({ observations: [], next_cursor: null, has_more: false });
    const [obsSql, obsParams] = query.mock.calls[1] as unknown as [string, unknown[]];
    expect(obsSql).toContain(
      "AND (COALESCE(oc.code, ''), od.canonical_name, o.id) > ($2, $3, $4::uuid)",
    );
    expect(obsParams).toEqual([reportId, "", "albumin", obsA, 26]);
  });

  it("rejects malformed cursor with 400 VALIDATION_ERROR before querying DB", async () => {
    const query = mock(async () => ({ rowCount: 0, rows: [] }));
    const db = { query } as unknown as Database;
    const service = new ListReportObservationsService(db);

    let caught: unknown;
    try {
      await service.execute(userId, reportId, { cursor: "%%%" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
    expect((caught as AppError).code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(query).not.toHaveBeenCalled();
  });

  it("controller rejects invalid limit with 400 VALIDATION_ERROR", async () => {
    const execute = mock(async () => ({ observations: [], next_cursor: null, has_more: false }));
    const controller = new ListReportObservationsController({ execute });
    const res = {
      status: mock(() => res),
      json: mock(() => res),
    } as unknown as Response;

    let caught: unknown;
    try {
      await controller.handle(
        {
          user: { id: userId },
          params: { id: reportId },
          query: { limit: "0" },
        } as unknown as Request,
        res,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });
});
