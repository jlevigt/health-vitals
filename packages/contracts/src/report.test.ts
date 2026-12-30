import { describe, expect, it } from "bun:test";
import {
  ListObservationsQuerySchema,
  ListReportsQuerySchema,
  listObservationsResponseSchema,
  listReportsResponseSchema,
} from "./report.ts";

describe("Report Contracts — Cursor Pagination", () => {
  const reportId = "11111111-1111-4111-8111-111111111111";
  const fileId = "22222222-2222-4222-8222-222222222222";
  const obsId = "33333333-3333-4333-8333-333333333333";

  it("accepts optional limit and cursor on report and observation list queries", () => {
    expect(ListReportsQuerySchema.safeParse({}).success).toBe(true);
    expect(ListReportsQuerySchema.safeParse({ limit: "10", cursor: "opaque" }).success).toBe(true);
    expect(ListObservationsQuerySchema.safeParse({ limit: 50 }).success).toBe(true);
    expect(ListObservationsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it("validates paginated report list response envelope", () => {
    const parsed = listReportsResponseSchema.safeParse({
      reports: [
        {
          id: reportId,
          file_id: fileId,
          fileName: "lab.pdf",
          date: "2026-12-01",
          lab_name: "Lab",
          observationsCount: 4,
        },
      ],
      next_cursor: "next-cursor",
      has_more: true,
    });
    expect(parsed.success).toBe(true);
    expect(listReportsResponseSchema.safeParse([]).success).toBe(false);
  });

  it("validates paginated observation list response envelope", () => {
    const parsed = listObservationsResponseSchema.safeParse({
      observations: [
        {
          id: obsId,
          name: "Glucose",
          value: "90",
          unit: "mg/dL",
          interpretation: "Normal",
          category: "glucose_metabolism",
          reference_low: 70,
          reference_high: 99,
        },
      ],
      next_cursor: null,
      has_more: false,
    });
    expect(parsed.success).toBe(true);
    expect(listObservationsResponseSchema.safeParse([]).success).toBe(false);
  });
});
