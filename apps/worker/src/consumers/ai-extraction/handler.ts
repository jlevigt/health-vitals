/**
 * Process File Job Handler
 *
 * Implements a lease- and fencing-token-protected worker lifecycle:
 * 1. Lock file row (`FOR UPDATE`), claim QUEUED or expired PROCESSING lease
 * 2. Enforce retry cap (`MAX_PROCESSING_ATTEMPTS`)
 * 3. Renew processing lease periodically while active
 * 4. Download PDF (with cooperative AbortSignal) and extract text
 * 5. Call LLM, record metrics, and atomically persist report + fenced SUCCEEDED
 */

import { randomUUID } from "node:crypto";
import { DocumentCategory, type FileProcessJobPayload, FileStatus } from "@health-vitals/contracts";
import type { Database, LLMProvider, Logger, StorageClient } from "@health-vitals/platform";
import { Buckets } from "@health-vitals/platform";
import { getTracer, withSpan } from "@health-vitals/platform/telemetry";
import {
  classifyDocument,
  type DocumentClassification,
  detectMimeTypeFromMagicBytes,
  UNSUPPORTED_FILE_FORMAT_ERROR_CODE,
  UnsupportedFileFormatError,
} from "./document-taxonomy.ts";
import { JobAbortedError, processWithLlm } from "./llm-processor.ts";
import { extractTextFromPdf } from "./pdf-extractor.ts";

export const MAX_PROCESSING_ATTEMPTS = 3;
export const DEFAULT_LEASE_DURATION_SECONDS = 180;
export const DEFAULT_LEASE_RENEWAL_INTERVAL_MS = 60_000;

export interface JobContext {
  db: Database;
  storage: StorageClient;
  logger: Logger;
  llmProvider: LLMProvider;
  uploadsBucket?: string;
  signal?: AbortSignal;
  leaseDurationSeconds?: number;
  leaseRenewalIntervalMs?: number;
  onActiveLeaseSkipped?: () => void;
}

interface LockedFileRow {
  id: string;
  status: string;
  original_filename: string;
  processing_lease_expires_at: Date | string | null;
  processing_attempts: number | null;
}

type ClaimOutcome =
  | { claimed: false; reason: "active_lease" | "not_eligible" }
  | { claimed: true; attemptId: string; filename: string; attemptNumber: number };

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || error instanceof JobAbortedError) {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

function isExpiredLease(file: LockedFileRow): boolean {
  if (file.status !== FileStatus.PROCESSING || !file.processing_lease_expires_at) {
    return false;
  }
  return new Date(file.processing_lease_expires_at).getTime() < Date.now();
}

async function claimFileLease(
  db: Database,
  fileId: string,
  leaseDurationSeconds: number,
  logger: Logger,
): Promise<ClaimOutcome> {
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const fileResult = await client.query<LockedFileRow>(
      `SELECT id, status, original_filename, processing_lease_expires_at, processing_attempts
       FROM files
       WHERE id = $1
       FOR UPDATE`,
      [fileId],
    );

    if (fileResult.rows.length === 0) {
      await client.query("ROLLBACK");
      throw new Error(`File not found: ${fileId}`);
    }

    const file = fileResult.rows[0];
    const expiredLease = isExpiredLease(file);

    if (file.status !== FileStatus.QUEUED && !expiredLease) {
      logger.warn("File not eligible for processing, skipping", {
        fileId,
        currentStatus: file.status,
      });
      await client.query("ROLLBACK");
      return {
        claimed: false,
        reason: file.status === FileStatus.PROCESSING ? "active_lease" : "not_eligible",
      };
    }

    const previousAttempts = file.processing_attempts ?? 0;
    if (previousAttempts >= MAX_PROCESSING_ATTEMPTS) {
      await client.query(
        `UPDATE files
         SET status = $1,
             error_code = $2,
             processing_lease_expires_at = NULL,
             processed_at = now()
         WHERE id = $3`,
        [FileStatus.FAILED_TERMINAL, "MAX_ATTEMPTS_EXCEEDED", fileId],
      );
      await client.query("COMMIT");
      logger.warn("File exceeded max processing attempts; marked FAILED_TERMINAL", {
        fileId,
        attempts: previousAttempts,
      });
      return { claimed: false, reason: "not_eligible" };
    }

    const attemptId = randomUUID();
    const attemptNumber = previousAttempts + 1;

    await client.query(
      `UPDATE files
       SET status = $1,
           processing_attempt_id = $2,
           processing_lease_expires_at = now() + ($3 * interval '1 second'),
           processing_attempts = $4
       WHERE id = $5`,
      [FileStatus.PROCESSING, attemptId, leaseDurationSeconds, attemptNumber, fileId],
    );
    await client.query("COMMIT");

    logger.info("File locked and lease acquired", {
      fileId,
      attemptId,
      attemptNumber,
      reclaimedExpiredLease: expiredLease,
      filename: file.original_filename,
    });

    return {
      claimed: true,
      attemptId,
      filename: file.original_filename,
      attemptNumber,
    };
  } catch (error: unknown) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors
    }
    throw error;
  } finally {
    client.release();
  }
}

function startLeaseHeartbeat(
  db: Database,
  fileId: string,
  attemptId: string,
  leaseDurationSeconds: number,
  renewalIntervalMs: number,
  logger: Logger,
): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    void db
      .query(
        `UPDATE files
         SET processing_lease_expires_at = now() + ($1 * interval '1 second')
         WHERE id = $2
           AND status = $3
           AND processing_attempt_id = $4`,
        [leaseDurationSeconds, fileId, FileStatus.PROCESSING, attemptId],
      )
      .catch((error: unknown) => {
        logger.warn("Failed to renew processing lease", {
          fileId,
          attemptId,
          message: error instanceof Error ? error.message : String(error),
        });
      });
  }, renewalIntervalMs);
  timer.unref();
  return timer;
}

async function downloadFileBuffer(
  storage: StorageClient,
  db: Database,
  bucketName: string,
  objectKey: string,
  fileId: string,
  attemptId: string,
  logger: Logger,
  signal?: AbortSignal,
): Promise<Buffer> {
  if (signal?.aborted) {
    throw new JobAbortedError();
  }

  try {
    const fileBuffer = await storage.getFile(bucketName, objectKey, { abortSignal: signal });
    logger.info("File downloaded from storage", {
      fileId,
      sizeBytes: fileBuffer.length,
    });
    return fileBuffer;
  } catch (storageError: unknown) {
    if (isAbortError(storageError, signal)) {
      throw new JobAbortedError();
    }
    await setFileFailed(db, fileId, FileStatus.FAILED_RETRYABLE, "STORAGE_ERROR", attemptId);
    throw storageError;
  }
}

async function sniffAndClassifyFile(
  fileBuffer: Buffer,
  db: Database,
  fileId: string,
  attemptId: string,
  logger: Logger,
  signal?: AbortSignal,
): Promise<{ classification: DocumentClassification; extractedText: string }> {
  if (signal?.aborted) {
    throw new JobAbortedError();
  }

  const detectedMime = detectMimeTypeFromMagicBytes(fileBuffer);
  if (!detectedMime) {
    logger.error("Unsupported file format rejected by magic-byte inspection", {
      fileId,
      errorCode: UNSUPPORTED_FILE_FORMAT_ERROR_CODE,
      sizeBytes: fileBuffer.length,
    });
    await setFileFailed(
      db,
      fileId,
      FileStatus.FAILED_TERMINAL,
      UNSUPPORTED_FILE_FORMAT_ERROR_CODE,
      attemptId,
    );
    throw new UnsupportedFileFormatError();
  }

  if (detectedMime !== "application/pdf") {
    const classification = classifyDocument(fileBuffer);
    return { classification, extractedText: "" };
  }

  let extractedText: string;
  try {
    extractedText = await extractTextFromPdf(fileBuffer);
  } catch (parseError: unknown) {
    if (isAbortError(parseError, signal)) {
      throw new JobAbortedError();
    }
    await setFileFailed(db, fileId, FileStatus.FAILED_RETRYABLE, "PDF_PARSE_ERROR", attemptId);
    throw parseError;
  }

  const classification = classifyDocument(fileBuffer, extractedText);
  logger.info("Text extracted from PDF", {
    fileId,
    textLength: extractedText.length,
    documentCategory: classification.documentCategory,
  });

  return { classification, extractedText };
}

export async function processFileJob(
  payload: FileProcessJobPayload,
  ctx: JobContext,
): Promise<void> {
  const { file_id, object_key, user_id, correlation_id: correlationId } = payload;
  const { db, storage, logger, llmProvider, signal } = ctx;
  const leaseDurationSeconds = ctx.leaseDurationSeconds ?? DEFAULT_LEASE_DURATION_SECONDS;
  const leaseRenewalIntervalMs = ctx.leaseRenewalIntervalMs ?? DEFAULT_LEASE_RENEWAL_INTERVAL_MS;
  const bucketName = ctx.uploadsBucket ?? Buckets.UPLOADS;

  if (signal?.aborted) {
    throw new JobAbortedError();
  }

  const tracer = getTracer("health-vitals-worker");
  const jobLogger = correlationId ? logger.child({ correlationId }) : logger;

  const claim = await withSpan(
    tracer,
    "worker.lease_claim",
    () => claimFileLease(db, file_id, leaseDurationSeconds, jobLogger),
    { attributes: { "file.id": file_id } },
  );
  if (!claim.claimed) {
    if (claim.reason === "active_lease") {
      ctx.onActiveLeaseSkipped?.();
    }
    return;
  }

  const attemptLogger = jobLogger.child({ attemptId: claim.attemptId });

  const heartbeat = startLeaseHeartbeat(
    db,
    file_id,
    claim.attemptId,
    leaseDurationSeconds,
    leaseRenewalIntervalMs,
    attemptLogger,
  );

  try {
    const fileBuffer = await withSpan(
      tracer,
      "s3.download_file",
      async (span) => {
        const buffer = await downloadFileBuffer(
          storage,
          db,
          bucketName,
          object_key,
          file_id,
          claim.attemptId,
          attemptLogger,
          signal,
        );
        span.setAttribute("file.size_bytes", buffer.length);
        return buffer;
      },
      { attributes: { "file.id": file_id, "storage.bucket": bucketName } },
    );

    const { classification, extractedText } = await withSpan(
      tracer,
      "worker.document_taxonomy",
      async (span) => {
        const result = await sniffAndClassifyFile(
          fileBuffer,
          db,
          file_id,
          claim.attemptId,
          attemptLogger,
          signal,
        );
        span.setAttribute("document.category", result.classification.documentCategory);
        span.setAttribute("file.mime_type", result.classification.mimeType);
        return result;
      },
      { attributes: { "file.id": file_id } },
    );

    attemptLogger.info("Document classified for extraction", {
      fileId: file_id,
      documentCategory: classification.documentCategory,
      mimeType: classification.mimeType,
      extractedTextLength: classification.extractedTextLength,
      hasEmbeddedImages: classification.hasEmbeddedImages,
    });

    const isMultimodal = classification.documentCategory !== DocumentCategory.DIGITAL_PDF;

    await processWithLlm(
      db,
      file_id,
      user_id,
      extractedText,
      claim.filename,
      attemptLogger,
      llmProvider,
      {
        attemptId: claim.attemptId,
        signal,
        documentCategory: classification.documentCategory,
        ...(isMultimodal
          ? {
              multimodal: {
                buffer: fileBuffer,
                mimeType: classification.mimeType,
                documentCategory: classification.documentCategory,
              },
            }
          : {}),
      },
    );

    attemptLogger.info("File processing completed successfully", {
      fileId: file_id,
      attemptId: claim.attemptId,
      documentCategory: classification.documentCategory,
    });
  } finally {
    clearInterval(heartbeat);
  }
}

async function setFileFailed(
  db: Database,
  fileId: string,
  status: (typeof FileStatus)[keyof typeof FileStatus],
  errorCode: string,
  attemptId: string,
): Promise<void> {
  await db.query(
    `UPDATE files
     SET status = $1,
         error_code = $2,
         processing_lease_expires_at = NULL,
         processed_at = now()
     WHERE id = $3 AND processing_attempt_id = $4`,
    [status, errorCode, fileId, attemptId],
  );
}
