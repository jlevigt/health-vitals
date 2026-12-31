/**
 * LLM Processor
 *
 * Handles LLM API calls with:
 * - Dynamic model-scoped rate limit checking before calls
 * - Request tracking for observability
 * - Cooperative cancellation checks
 * - Fenced atomic persistence of reports, observations, and final file status
 */

import {
  DocumentCategory,
  EXTRACTION_PROMPT_VERSION,
  FileStatus,
  type LLMProviderResponse,
  type LLMProviderType,
  type LLMResult,
  type ModelQuota,
  NORMALIZER_VERSION,
  type SupportedFileMimeType,
} from "@health-vitals/contracts";
import type { Database, LLMProvider, Logger } from "@health-vitals/platform";
import { getTracer, withSpan } from "@health-vitals/platform/telemetry";

export const VISION_UNSUPPORTED_ERROR_CODE = "VISION_UNSUPPORTED";

export class VisionUnsupportedError extends Error {
  readonly code = VISION_UNSUPPORTED_ERROR_CODE;

  constructor(provider: LLMProviderType, model: string, documentCategory: DocumentCategory) {
    super(
      `LLM provider '${provider}' (model '${model}') does not support multimodal vision extraction for ${documentCategory}`,
    );
    this.name = "VisionUnsupportedError";
  }
}

export class JobAbortedError extends Error {
  constructor(message = "Job aborted due to worker shutdown") {
    super(message);
    this.name = "JobAbortedError";
  }
}

export type RateLimitWindow = "rpm" | "tpm" | "rpd";

export class RateLimitError extends Error {
  readonly window: RateLimitWindow;
  readonly retryAfterMs?: number;

  constructor(window: RateLimitWindow, retryAfterMs?: number) {
    super("Rate limit exceeded, job requeued");
    this.name = "RateLimitError";
    this.window = window;
    this.retryAfterMs = retryAfterMs;
  }
}

export class LeaseLostError extends Error {
  constructor(fileId: string, attemptId: string) {
    super(`Processing lease lost for file ${fileId} (attempt ${attemptId})`);
    this.name = "LeaseLostError";
  }
}

export interface MultimodalExtractionPayload {
  buffer: Buffer;
  mimeType: SupportedFileMimeType;
  documentCategory: DocumentCategory;
}

export interface ProcessWithLlmOptions {
  attemptId?: string;
  signal?: AbortSignal;
  documentCategory?: DocumentCategory;
  multimodal?: MultimodalExtractionPayload;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new JobAbortedError();
  }
}

async function invokeProvider(
  llmProvider: LLMProvider,
  extractedText: string,
  filename: string,
  useMultimodal: boolean,
  multimodal?: MultimodalExtractionPayload,
): Promise<LLMProviderResponse> {
  if (!useMultimodal) {
    return llmProvider.processDocument(extractedText, filename);
  }
  if (!llmProvider.processMultimodalDocument || !multimodal) {
    throw new VisionUnsupportedError(
      llmProvider.provider,
      llmProvider.model,
      multimodal?.documentCategory ?? DocumentCategory.IMAGE,
    );
  }
  return llmProvider.processMultimodalDocument({
    buffer: multimodal.buffer,
    mimeType: multimodal.mimeType,
    fileName: filename,
    extractedText: extractedText.trim().length > 0 ? extractedText : undefined,
    documentCategory: multimodal.documentCategory,
  });
}

async function ensureVisionSupported(
  db: Database,
  fileId: string,
  llmProvider: LLMProvider,
  documentCategory: DocumentCategory,
  logger: Logger,
  attemptId?: string,
): Promise<void> {
  if (documentCategory === DocumentCategory.DIGITAL_PDF || llmProvider.processMultimodalDocument) {
    return;
  }

  logger.error("Active LLM provider does not support multimodal vision extraction", {
    fileId,
    provider: llmProvider.provider,
    model: llmProvider.model,
    documentCategory,
    errorCode: VISION_UNSUPPORTED_ERROR_CODE,
  });
  await markFileFailed(
    db,
    fileId,
    FileStatus.FAILED_TERMINAL,
    VISION_UNSUPPORTED_ERROR_CODE,
    attemptId,
  );
  throw new VisionUnsupportedError(llmProvider.provider, llmProvider.model, documentCategory);
}

export async function processWithLlm(
  db: Database,
  fileId: string,
  _userId: string,
  extractedText: string,
  filename: string,
  logger: Logger,
  llmProvider: LLMProvider,
  options?: ProcessWithLlmOptions,
): Promise<void> {
  const { provider, model } = llmProvider;
  const quota = llmProvider.getQuota();
  const attemptId = options?.attemptId;
  const signal = options?.signal;
  const documentCategory =
    options?.documentCategory ??
    options?.multimodal?.documentCategory ??
    DocumentCategory.DIGITAL_PDF;
  const useMultimodal = documentCategory !== DocumentCategory.DIGITAL_PDF;

  assertNotAborted(signal);
  await ensureVisionSupported(db, fileId, llmProvider, documentCategory, logger, attemptId);

  // Check rate limits if provider/model enforces a quota (bypassed for mock and local Ollama)
  if (quota !== null) {
    const exceeded = await checkRateLimits(db, provider, model, quota, logger);
    if (exceeded !== null) {
      // Release lease and set file back to QUEUED without burning a processing attempt
      await db.query(
        `UPDATE files
         SET status = $1,
             processing_attempt_id = NULL,
             processing_lease_expires_at = NULL,
             processing_attempts = GREATEST(0, COALESCE(processing_attempts, 1) - 1),
             enqueued_at = COALESCE(enqueued_at, now())
         WHERE id = $2`,
        [FileStatus.QUEUED, fileId],
      );
      throw new RateLimitError(exceeded.window, exceeded.retryAfterMs);
    }
  }

  assertNotAborted(signal);

  // Record LLM request start with extraction versioning metadata
  const llmRequestResult = await db.query(
    `INSERT INTO llm_requests (file_id, provider, model, prompt_version, normalizer_version, started_at)
     VALUES ($1, $2, $3, $4, $5, now())
     RETURNING id`,
    [fileId, provider, model, EXTRACTION_PROMPT_VERSION, NORMALIZER_VERSION],
  );
  const llmRequestId = llmRequestResult.rows[0].id as string;

  const tracer = getTracer("health-vitals-worker");
  const startTime = Date.now();
  let providerResponse: LLMProviderResponse;

  try {
    providerResponse = await withSpan(
      tracer,
      "llm.extract_biomarkers",
      () =>
        invokeProvider(llmProvider, extractedText, filename, useMultimodal, options?.multimodal),
      {
        attributes: {
          "file.id": fileId,
          "llm.provider": provider,
          "llm.model": model,
          "document.category": documentCategory,
        },
      },
    );
  } catch (llmError: unknown) {
    const latency = Date.now() - startTime;
    const errorMessage = llmError instanceof Error ? llmError.message : String(llmError);

    logger.error("LLM document extraction failed", {
      fileId,
      provider,
      model,
      documentCategory,
      promptVersion: EXTRACTION_PROMPT_VERSION,
      normalizerVersion: NORMALIZER_VERSION,
      latencyMs: latency,
      error: errorMessage,
    });

    // Update LLM request with error
    await db.query(
      `UPDATE llm_requests
       SET finished_at = now(), latency_ms = $1, error_code = $2, error_message = $3
       WHERE id = $4`,
      [latency, "LLM_ERROR", errorMessage, llmRequestId],
    );

    if (signal?.aborted) {
      throw new JobAbortedError();
    }

    await markFileFailed(db, fileId, FileStatus.FAILED_RETRYABLE, "LLM_ERROR", attemptId);
    throw llmError;
  }

  const latency = Date.now() - startTime;
  const {
    data: response,
    usage,
    model: responseModel,
    prompt_version: promptVersion,
    normalizer_version: normalizerVersion,
  } = providerResponse;

  const effectivePromptVersion = promptVersion ?? EXTRACTION_PROMPT_VERSION;
  const effectiveNormalizerVersion = normalizerVersion ?? NORMALIZER_VERSION;

  // Update LLM request with success, metrics, and version metadata
  await db.query(
    `UPDATE llm_requests
     SET finished_at = now(),
         latency_ms = $1,
         prompt_tokens = $2,
         completion_tokens = $3,
         total_tokens = $4,
         model = COALESCE($5, model),
         prompt_version = COALESCE($6, prompt_version),
         normalizer_version = COALESCE($7, normalizer_version)
     WHERE id = $8`,
    [
      latency,
      usage?.prompt_tokens ?? null,
      usage?.completion_tokens ?? null,
      usage?.total_tokens ?? null,
      responseModel ?? null,
      effectivePromptVersion,
      effectiveNormalizerVersion,
      llmRequestId,
    ],
  );

  assertNotAborted(signal);
  await withSpan(
    tracer,
    "db.persist_report",
    () =>
      persistReportAndObservations(db, fileId, response, logger, attemptId, {
        promptVersion: effectivePromptVersion,
        normalizerVersion: effectiveNormalizerVersion,
        documentCategory,
      }),
    {
      attributes: {
        "file.id": fileId,
        "report.observations_count": response.observations.length,
        "document.category": documentCategory,
      },
    },
  );
}

async function markFileFailed(
  db: Database,
  fileId: string,
  status: (typeof FileStatus)[keyof typeof FileStatus],
  errorCode: string,
  attemptId?: string,
): Promise<void> {
  if (attemptId) {
    await db.query(
      `UPDATE files
       SET status = $1, error_code = $2, processing_lease_expires_at = NULL, processed_at = now()
       WHERE id = $3 AND processing_attempt_id = $4`,
      [status, errorCode, fileId, attemptId],
    );
    return;
  }

  await db.query(
    `UPDATE files
     SET status = $1, error_code = $2, processing_lease_expires_at = NULL, processed_at = now()
     WHERE id = $3`,
    [status, errorCode, fileId],
  );
}

type DatabaseClient = Awaited<ReturnType<Database["connect"]>>;

async function resolveObservationDefId(
  client: DatabaseClient,
  obs: LLMResult["observations"][number],
): Promise<string> {
  const defResult = await client.query(
    `SELECT id FROM observation_definitions WHERE canonical_name = $1`,
    [obs.canonical_name],
  );

  if (defResult.rows.length > 0) {
    return defResult.rows[0].id as string;
  }

  const categoryResult = await client.query(
    `INSERT INTO observation_categories (code, display_name)
     VALUES ($1, $2)
     ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
     RETURNING id`,
    [obs.category, obs.category.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())],
  );
  const categoryId = categoryResult.rows[0].id as number;

  const newDefResult = await client.query(
    `INSERT INTO observation_definitions (category_id, canonical_name, base_unit)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [categoryId, obs.canonical_name, obs.base_unit || "unknown"],
  );
  return newDefResult.rows[0].id as string;
}

async function persistReportAndObservations(
  db: Database,
  fileId: string,
  response: LLMResult,
  logger: Logger,
  attemptId?: string,
  versionMeta?: {
    promptVersion: string;
    normalizerVersion: string;
    documentCategory?: DocumentCategory;
  },
): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // When fenced by attemptId, verify and claim the terminal transition inside
    // the exact same transaction so a stale/expired attempt can NEVER persist a
    // duplicate report or overwrite a newer attempt.
    if (attemptId) {
      const fenceResult = await client.query(
        `UPDATE files
         SET status = $1,
             processed_at = now(),
             processing_lease_expires_at = NULL
         WHERE id = $2
           AND status = $3
           AND processing_attempt_id = $4
         RETURNING id`,
        [FileStatus.SUCCEEDED, fileId, FileStatus.PROCESSING, attemptId],
      );

      if (fenceResult.rowCount === 0) {
        throw new LeaseLostError(fileId, attemptId);
      }
    }

    // Insert report
    const reportResult = await client.query(
      `INSERT INTO reports (file_id, collection_date, lab_name)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [fileId, response.collection_date, response.lab_name],
    );
    const reportId = reportResult.rows[0].id as string;

    // Insert observations
    for (const obs of response.observations) {
      const observationDefId = await resolveObservationDefId(client, obs);

      await client.query(
        `INSERT INTO observations (
          report_id, observation_id, raw_name, raw_value, raw_unit,
          normalized_value, reference_low, reference_high
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          reportId,
          observationDefId,
          obs.raw_name,
          obs.raw_value,
          obs.raw_unit ?? null,
          obs.normalized_value ?? null,
          obs.reference_low ?? null,
          obs.reference_high ?? null,
        ],
      );
    }

    await client.query("COMMIT");

    logger.info("Report and observations persisted", {
      fileId,
      reportId,
      observationsCount: response.observations.length,
      documentCategory: versionMeta?.documentCategory,
      promptVersion: versionMeta?.promptVersion,
      normalizerVersion: versionMeta?.normalizerVersion,
    });
  } catch (dbError: unknown) {
    await client.query("ROLLBACK");

    if (dbError instanceof LeaseLostError) {
      logger.warn("Rolled back persistence because processing lease was lost", {
        fileId,
        attemptId,
      });
      throw dbError;
    }

    await markFileFailed(db, fileId, FileStatus.FAILED_RETRYABLE, "DB_ERROR", attemptId);
    throw dbError;
  } finally {
    client.release();
  }
}

const MINUTE_WINDOW_MS = 60_000;
const MINUTE_WINDOW_MIN_RETRY_MS = 1_000;
const MINUTE_WINDOW_MAX_RETRY_MS = 65_000;
const MINUTE_WINDOW_SAFETY_BUFFER_MS = 1_000;

interface RateLimitCheckResult {
  window: RateLimitWindow;
  retryAfterMs?: number;
}

function computeMinuteWindowRetryAfterMs(oldestStartedAt: unknown): number {
  if (oldestStartedAt === null || oldestStartedAt === undefined) {
    return MINUTE_WINDOW_MS;
  }

  let oldestMs: number;
  if (oldestStartedAt instanceof Date) {
    oldestMs = oldestStartedAt.getTime();
  } else if (typeof oldestStartedAt === "string" || typeof oldestStartedAt === "number") {
    oldestMs = new Date(oldestStartedAt).getTime();
  } else {
    oldestMs = Number.NaN;
  }

  if (!Number.isFinite(oldestMs)) {
    return MINUTE_WINDOW_MS;
  }

  return Math.min(
    MINUTE_WINDOW_MAX_RETRY_MS,
    Math.max(
      MINUTE_WINDOW_MIN_RETRY_MS,
      oldestMs + MINUTE_WINDOW_MS - Date.now() + MINUTE_WINDOW_SAFETY_BUFFER_MS,
    ),
  );
}

async function checkRateLimits(
  db: Database,
  provider: LLMProviderType,
  model: string,
  quota: ModelQuota,
  logger: Logger,
): Promise<RateLimitCheckResult | null> {
  // Check requests per minute (RPM)
  const rpmResult = await db.query(
    `SELECT COUNT(*) as count, MIN(started_at) as oldest_started_at
     FROM llm_requests
     WHERE provider = $1 AND model = $2
       AND started_at > now() - interval '1 minute'`,
    [provider, model],
  );
  const rpm = parseInt(rpmResult.rows[0].count, 10);

  if (rpm >= quota.rpm) {
    const retryAfterMs = computeMinuteWindowRetryAfterMs(rpmResult.rows[0].oldest_started_at);
    logger.warn("Rate limit exceeded (RPM)", {
      provider,
      model,
      current: rpm,
      limit: quota.rpm,
      retryAfterMs,
    });
    return { window: "rpm", retryAfterMs };
  }

  // Check requests per day (RPD)
  const rpdResult = await db.query(
    `SELECT COUNT(*) as count
     FROM llm_requests
     WHERE provider = $1 AND model = $2
       AND started_at >= date_trunc('day', now())`,
    [provider, model],
  );
  const rpd = parseInt(rpdResult.rows[0].count, 10);

  if (rpd >= quota.rpd) {
    logger.warn("Rate limit exceeded (RPD)", {
      provider,
      model,
      current: rpd,
      limit: quota.rpd,
    });
    return { window: "rpd" };
  }

  // Check tokens per minute (TPM)
  const tpmResult = await db.query(
    `SELECT COALESCE(SUM(total_tokens), 0) as tokens, MIN(started_at) as oldest_started_at
     FROM llm_requests
     WHERE provider = $1 AND model = $2
       AND started_at > now() - interval '1 minute'`,
    [provider, model],
  );
  const tpm = parseInt(tpmResult.rows[0].tokens, 10);

  if (tpm >= quota.tpm) {
    const retryAfterMs = computeMinuteWindowRetryAfterMs(tpmResult.rows[0].oldest_started_at);
    logger.warn("Rate limit exceeded (TPM)", {
      provider,
      model,
      current: tpm,
      limit: quota.tpm,
      retryAfterMs,
    });
    return { window: "tpm", retryAfterMs };
  }

  return null;
}
