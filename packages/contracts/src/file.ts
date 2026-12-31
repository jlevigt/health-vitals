import { z } from "zod";
import { PaginationQuerySchema } from "./pagination.ts";

/**
 * File status constants matching database CHECK constraint
 */
export const FileStatus = {
  CREATED: "CREATED",
  QUEUED: "QUEUED",
  PROCESSING: "PROCESSING",
  SUCCEEDED: "SUCCEEDED",
  FAILED_RETRYABLE: "FAILED_RETRYABLE",
  FAILED_TERMINAL: "FAILED_TERMINAL",
} as const;

export type FileStatus = (typeof FileStatus)[keyof typeof FileStatus];

/**
 * Zod schema for file status
 */
export const FileStatusSchema = z.nativeEnum(FileStatus);

/**
 * Supported MIME types for clinical lab report uploads (PDF and direct images)
 */
export const SUPPORTED_FILE_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type SupportedFileMimeType = (typeof SUPPORTED_FILE_MIME_TYPES)[number];

/**
 * Zod schema for supported upload MIME types
 */
export const SupportedFileMimeTypeSchema = z.enum(SUPPORTED_FILE_MIME_TYPES);

/**
 * Canonical S3 object key extensions matching supported MIME types
 */
export const FILE_MIME_TYPE_EXTENSIONS: Record<SupportedFileMimeType, string> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

/**
 * Type guard verifying a MIME type string is supported for upload/extraction
 */
export function isSupportedFileMimeType(value: string): value is SupportedFileMimeType {
  return (SUPPORTED_FILE_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Document taxonomy categories used by the extraction worker routing strategy
 */
export const DocumentCategory = {
  DIGITAL_PDF: "DIGITAL_PDF",
  SCANNED_PDF: "SCANNED_PDF",
  HYBRID_PDF: "HYBRID_PDF",
  IMAGE: "IMAGE",
} as const;

export type DocumentCategory = (typeof DocumentCategory)[keyof typeof DocumentCategory];

/**
 * Zod schema for document taxonomy category
 */
export const DocumentCategorySchema = z.nativeEnum(DocumentCategory);

/**
 * Maximum allowed file size for a single upload (15 MB)
 */
export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;

/**
 * Zod schema for a single file upload request item.
 * Defaults `content_type` to `"application/pdf"` when omitted for backward compatibility.
 */
export const FileUploadItemSchema = z.object({
  original_filename: z.string().min(1).max(255),
  size_bytes: z.number().positive().max(MAX_FILE_SIZE_BYTES),
  content_type: SupportedFileMimeTypeSchema.default("application/pdf"),
});

export type FileUploadItem = z.infer<typeof FileUploadItemSchema>;

/**
 * Schema for requesting multiple upload URLs
 */
export const RequestUploadBodySchema = z.object({
  files: z.array(FileUploadItemSchema).min(1).max(10),
});

export type RequestUploadBody = z.infer<typeof RequestUploadBodySchema>;

/**
 * Schema for confirming an upload is complete
 */
export const ConfirmUploadBodySchema = z.object({
  etag: z.string().optional(),
  checksum: z.string().optional(),
});

export type ConfirmUploadBody = z.infer<typeof ConfirmUploadBodySchema>;

/**
 * Query params for listing files
 */
export const ListFilesQuerySchema = PaginationQuerySchema.extend({
  status: FileStatusSchema.optional(),
});

export type ListFilesQuery = z.infer<typeof ListFilesQuerySchema>;

/**
 * Maximum allowed length for HTTP/queue correlation IDs (X-Request-Id)
 */
export const CORRELATION_ID_MAX_LENGTH = 128;

/**
 * Allowed characters for HTTP/queue correlation IDs (safe for logs and headers)
 */
export const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Zod schema for correlation IDs propagated via X-Request-Id and RabbitMQ jobs
 */
export const CorrelationIdSchema = z
  .string()
  .min(1)
  .max(CORRELATION_ID_MAX_LENGTH)
  .regex(CORRELATION_ID_PATTERN);

/**
 * Zod schema for file processing jobs sent to RabbitMQ.
 *
 * Uses default strip behavior (never `.strict()`) so older workers safely ignore
 * additive optional fields produced by newer API versions during N/N+1 rollouts
 * or rollbacks.
 */
export const FileProcessJobPayloadSchema = z.object({
  file_id: z.string().uuid(),
  object_key: z.string().min(1),
  user_id: z.string().uuid(),
  enqueued_at: z.string().min(1),
  correlation_id: CorrelationIdSchema.optional(),
  traceparent: z.string().min(1).max(128).optional(),
});

/**
 * Payload for file processing jobs sent to RabbitMQ
 */
export type FileProcessJobPayload = z.infer<typeof FileProcessJobPayloadSchema>;

/**
 * File record as stored in the database
 */
export interface FileRecord {
  id: string;
  user_id: string;
  original_filename: string;
  object_key: string;
  size_bytes: number;
  content_type: string;
  status: FileStatus;
  error_code: string | null;
  created_at: Date;
  enqueued_at: Date | null;
  processed_at: Date | null;
}

/**
 * Request to upload files - single file entry
 */
export interface FileUploadRequest {
  original_filename: string;
  size_bytes: number;
  content_type: string;
}

/**
 * Response with signed URL for uploading
 */
export const fileUploadUrlResponseSchema = z.object({
  file_id: z.string().uuid(),
  object_key: z.string().min(1),
  upload_url: z.string().url(),
  expires_at: z.string(),
});

export type FileUploadUrlResponse = z.infer<typeof fileUploadUrlResponseSchema>;

/**
 * Response for POST /files/uploads
 */
export const requestUploadResponseSchema = z.object({
  files: z.array(fileUploadUrlResponseSchema),
});

export type RequestUploadResponse = z.infer<typeof requestUploadResponseSchema>;

/**
 * Response for POST /files/:file_id/upload-complete
 */
export const confirmUploadResponseSchema = z.object({
  file_id: z.string().uuid(),
  status: FileStatusSchema,
});

export type ConfirmUploadResponse = z.infer<typeof confirmUploadResponseSchema>;

/**
 * File item in list response
 */
export const fileListItemSchema = z.object({
  id: z.string().uuid(),
  filename: z.string(),
  status: FileStatusSchema,
  created_at: z.string(),
  processed_at: z.string().nullable(),
});

export type FileListItem = z.infer<typeof fileListItemSchema>;

/**
 * Response for GET /files
 */
export const listFilesResponseSchema = z.object({
  files: z.array(fileListItemSchema),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});

export type ListFilesResponse = z.infer<typeof listFilesResponseSchema>;

/**
 * Response for DELETE /files/:file_id
 */
export const deleteFileResponseSchema = z.object({
  file_id: z.string().uuid(),
  deleted: z.literal(true),
});

export type DeleteFileResponse = z.infer<typeof deleteFileResponseSchema>;

/**
 * Maximum number of unique file IDs allowed in a single bulk operation
 */
export const MAX_BULK_FILE_IDS = 50;

/**
 * Request body for bulk file operations (POST /v1/files/bulk-delete, POST /v1/files/reprocess)
 */
export const BulkFileIdsRequestSchema = z.object({
  file_ids: z
    .array(z.string().uuid())
    .min(1)
    .max(MAX_BULK_FILE_IDS)
    .refine(
      (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
      "file_ids must contain unique UUIDs",
    ),
});

export type BulkFileIdsRequest = z.infer<typeof BulkFileIdsRequestSchema>;

/**
 * Response for POST /v1/files/bulk-delete
 */
export const BulkDeleteFilesResponseSchema = z.object({
  deleted_ids: z.array(z.string().uuid()),
  not_found_ids: z.array(z.string().uuid()),
});

export type BulkDeleteFilesResponse = z.infer<typeof BulkDeleteFilesResponseSchema>;

/**
 * Response for POST /v1/files/reprocess
 */
export const BulkReprocessFilesResponseSchema = z.object({
  queued_ids: z.array(z.string().uuid()),
  skipped_ids: z.array(z.string().uuid()),
});

export type BulkReprocessFilesResponse = z.infer<typeof BulkReprocessFilesResponseSchema>;

/**
 * LLM request record for rate limiting and observability
 */
export interface LlmRequestRecord {
  id: string;
  file_id: string;
  provider: string;
  model: string;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  started_at: Date;
  finished_at: Date | null;
  latency_ms: number | null;
  error_code: string | null;
  error_message: string | null;
}
