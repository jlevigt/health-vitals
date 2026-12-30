import { describe, expect, it } from "bun:test";
import {
  BulkDeleteFilesResponseSchema,
  BulkFileIdsRequestSchema,
  BulkReprocessFilesResponseSchema,
  CORRELATION_ID_MAX_LENGTH,
  CorrelationIdSchema,
  FileProcessJobPayloadSchema,
  FileUploadItemSchema,
  MAX_BULK_FILE_IDS,
  MAX_FILE_SIZE_BYTES,
} from "./file.ts";

describe("File Contracts — Upload Size Guardrails", () => {
  it("exports MAX_FILE_SIZE_BYTES as 15 MB", () => {
    expect(MAX_FILE_SIZE_BYTES).toBe(15 * 1024 * 1024);
  });

  it("accepts a file exactly at the 15 MB limit", () => {
    const parsed = FileUploadItemSchema.safeParse({
      original_filename: "lab-report.pdf",
      size_bytes: MAX_FILE_SIZE_BYTES,
      content_type: "application/pdf",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.size_bytes).toBe(15 * 1024 * 1024);
    }
  });

  it("rejects a file exceeding the 15 MB limit by 1 byte", () => {
    const parsed = FileUploadItemSchema.safeParse({
      original_filename: "oversized-report.pdf",
      size_bytes: MAX_FILE_SIZE_BYTES + 1,
      content_type: "application/pdf",
    });

    expect(parsed.success).toBe(false);
  });
});

describe("File Contracts — Mixed-Version RabbitMQ Compatibility", () => {
  const baseV1Payload = {
    file_id: "11111111-1111-4111-8111-111111111111",
    object_key: "22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111.pdf",
    user_id: "22222222-2222-4222-8222-222222222222",
    enqueued_at: "2026-11-28T14:00:00.000Z",
  };

  it("accepts a valid v1 FileProcessJobPayload", () => {
    const parsed = FileProcessJobPayloadSchema.safeParse(baseV1Payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(baseV1Payload);
    }
  });

  it("accepts a payload with a valid optional correlation_id", () => {
    const payloadWithCorrelation = {
      ...baseV1Payload,
      correlation_id: "req_abc-123.45",
    };

    const parsed = FileProcessJobPayloadSchema.safeParse(payloadWithCorrelation);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(payloadWithCorrelation);
    }
  });

  it("rejects invalid correlation_id values (empty, oversized, unsafe characters)", () => {
    const invalidIds = [
      "",
      "a".repeat(CORRELATION_ID_MAX_LENGTH + 1),
      "has spaces",
      "bad/slash",
      "bad\nnewline",
      "bad:colon",
    ];

    for (const badId of invalidIds) {
      expect(CorrelationIdSchema.safeParse(badId).success).toBe(false);
      expect(
        FileProcessJobPayloadSchema.safeParse({
          ...baseV1Payload,
          correlation_id: badId,
        }).success,
      ).toBe(false);
    }

    expect(CorrelationIdSchema.safeParse("a".repeat(CORRELATION_ID_MAX_LENGTH)).success).toBe(true);
  });

  it("accepts v(N+1) payloads with additive unknown fields for backward/rollback compatibility", () => {
    const futurePayload = {
      ...baseV1Payload,
      correlation_id: "550e8400-e29b-41d4-a716-446655440000",
      schema_version: 2,
      trace_id: "trace-abc-123",
      priority: "normal",
    };

    const parsed = FileProcessJobPayloadSchema.safeParse(futurePayload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        ...baseV1Payload,
        correlation_id: "550e8400-e29b-41d4-a716-446655440000",
      });
    }
  });

  it("rejects malformed payloads with missing fields or invalid UUIDs", () => {
    expect(
      FileProcessJobPayloadSchema.safeParse({
        ...baseV1Payload,
        file_id: "not-a-uuid",
      }).success,
    ).toBe(false);

    expect(
      FileProcessJobPayloadSchema.safeParse({
        ...baseV1Payload,
        object_key: "",
      }).success,
    ).toBe(false);

    expect(
      FileProcessJobPayloadSchema.safeParse({
        file_id: baseV1Payload.file_id,
      }).success,
    ).toBe(false);
  });
});

describe("File Contracts — Bulk Action Schemas", () => {
  const idA = "11111111-1111-4111-8111-111111111111";
  const idB = "22222222-2222-4222-8222-222222222222";

  it("exports MAX_BULK_FILE_IDS as 50", () => {
    expect(MAX_BULK_FILE_IDS).toBe(50);
  });

  it("accepts non-empty unique UUID arrays up to MAX_BULK_FILE_IDS", () => {
    const single = BulkFileIdsRequestSchema.safeParse({ file_ids: [idA] });
    expect(single.success).toBe(true);

    const fifty = Array.from(
      { length: MAX_BULK_FILE_IDS },
      (_, idx) => `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
    );
    const maxParsed = BulkFileIdsRequestSchema.safeParse({ file_ids: fifty });
    expect(maxParsed.success).toBe(true);
  });

  it("rejects empty, oversized, duplicate, case-insensitive duplicate, and invalid UUID arrays", () => {
    expect(BulkFileIdsRequestSchema.safeParse({ file_ids: [] }).success).toBe(false);

    const fiftyOne = Array.from(
      { length: MAX_BULK_FILE_IDS + 1 },
      (_, idx) => `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
    );
    expect(BulkFileIdsRequestSchema.safeParse({ file_ids: fiftyOne }).success).toBe(false);

    expect(BulkFileIdsRequestSchema.safeParse({ file_ids: [idA, idA] }).success).toBe(false);
    expect(BulkFileIdsRequestSchema.safeParse({ file_ids: [idA, idA.toUpperCase()] }).success).toBe(
      false,
    );
    expect(BulkFileIdsRequestSchema.safeParse({ file_ids: ["not-a-uuid"] }).success).toBe(false);
  });

  it("validates bulk delete and bulk reprocess response schemas", () => {
    expect(
      BulkDeleteFilesResponseSchema.safeParse({
        deleted_ids: [idA],
        not_found_ids: [idB],
      }).success,
    ).toBe(true);
    expect(BulkDeleteFilesResponseSchema.safeParse({ deleted_ids: ["bad"] }).success).toBe(false);

    expect(
      BulkReprocessFilesResponseSchema.safeParse({
        queued_ids: [idA],
        skipped_ids: [idB],
      }).success,
    ).toBe(true);
    expect(BulkReprocessFilesResponseSchema.safeParse({ queued_ids: [idA] }).success).toBe(false);
  });
});
