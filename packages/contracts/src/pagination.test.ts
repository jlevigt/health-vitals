import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  DEFAULT_PAGE_LIMIT,
  decodeCursor,
  encodeCursor,
  MAX_PAGE_LIMIT,
  PaginationQuerySchema,
  paginationMetaSchema,
} from "./pagination.ts";

describe("Pagination Contracts", () => {
  it("exports default limit 50 and max limit 100", () => {
    expect(DEFAULT_PAGE_LIMIT).toBe(50);
    expect(MAX_PAGE_LIMIT).toBe(100);
  });

  it("accepts empty query and valid limit/cursor values", () => {
    expect(PaginationQuerySchema.safeParse({}).success).toBe(true);

    const parsed = PaginationQuerySchema.safeParse({ limit: "25", cursor: "abc_123-XYZ" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ limit: 25, cursor: "abc_123-XYZ" });
    }

    expect(PaginationQuerySchema.safeParse({ limit: 1 }).success).toBe(true);
    expect(PaginationQuerySchema.safeParse({ limit: MAX_PAGE_LIMIT }).success).toBe(true);
  });

  it("rejects out-of-range, non-integer, and empty limit/cursor values", () => {
    expect(PaginationQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: -1 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: MAX_PAGE_LIMIT + 1 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: 12.5 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: "abc" }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ limit: "" }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ cursor: "" }).success).toBe(false);
  });

  it("validates paginationMetaSchema", () => {
    expect(paginationMetaSchema.safeParse({ next_cursor: null, has_more: false }).success).toBe(
      true,
    );
    expect(
      paginationMetaSchema.safeParse({ next_cursor: "cursor-1", has_more: true }).success,
    ).toBe(true);
    expect(paginationMetaSchema.safeParse({ has_more: false }).success).toBe(false);
  });

  it("round-trips UTF-8 cursor payloads as unpadded base64url", () => {
    const schema = z.object({
      created_at: z.string().min(1),
      id: z.string().uuid(),
      label: z.string(),
    });
    const payload = {
      created_at: "2026-12-30T00:00:00.123456Z",
      id: "11111111-1111-4111-8111-111111111111",
      label: "hemograma-áéí",
    };

    const cursor = encodeCursor(payload);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cursor).not.toContain("=");
    expect(cursor).not.toContain("+");
    expect(cursor).not.toContain("/");

    expect(decodeCursor(cursor, schema)).toEqual(payload);
  });

  it("returns null for malformed base64url, invalid JSON, or schema mismatch", () => {
    const schema = z.object({ id: z.string().uuid() });

    expect(decodeCursor("", schema)).toBeNull();
    expect(decodeCursor("not base64!", schema)).toBeNull();
    expect(decodeCursor("a", schema)).toBeNull();
    expect(decodeCursor("ab=c", schema)).toBeNull();
    expect(decodeCursor(encodeCursor({ id: "not-a-uuid" }), schema)).toBeNull();

    const invalidJsonCursor = btoa("{bad-json").replace(/=+$/, "");
    expect(decodeCursor(invalidJsonCursor, schema)).toBeNull();
  });
});
