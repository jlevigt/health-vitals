import { describe, expect, it } from "bun:test";
import { FileProcessJobPayloadSchema, FileUploadItemSchema, MAX_FILE_SIZE_BYTES } from "../file.ts";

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

  it("accepts v(N+1) payloads with additive unknown fields for backward/rollback compatibility", () => {
    const futurePayload = {
      ...baseV1Payload,
      schema_version: 2,
      trace_id: "trace-abc-123",
      priority: "normal",
    };

    const parsed = FileProcessJobPayloadSchema.safeParse(futurePayload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(baseV1Payload);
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
