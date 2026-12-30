import { describe, expect, it, mock } from "bun:test";
import {
  DocumentCategory,
  ExamExtractionModel,
  FileStatus,
  LLMProviderType,
  type ModelQuota,
} from "@health-vitals/contracts";
import type { Database, LLMProvider, Logger } from "@health-vitals/platform";
import {
  processWithLlm,
  RateLimitError,
  VISION_UNSUPPORTED_ERROR_CODE,
  VisionUnsupportedError,
} from "./llm-processor.ts";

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

function createProviderMock(quota: ModelQuota): LLMProvider {
  return {
    provider: LLMProviderType.GOOGLE,
    model: ExamExtractionModel.GEMINI_2_5_FLASH,
    getQuota: () => quota,
    processDocument: mock(async () => {
      throw new Error("processDocument should not be invoked when rate limited");
    }),
  };
}

describe("llm-processor rate limit handling (unit)", () => {
  const fileId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  const quota: ModelQuota = { rpm: 5, rpd: 20, tpm: 100_000 };

  it("computes retryAfterMs from oldest_started_at on RPM limit and decrements processing_attempts", async () => {
    const oldestStartedAt = new Date(Date.now() - 20_000);
    const queries: Array<{ sql: string; params?: unknown[] }> = [];

    const dbQuery = mock(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("FROM llm_requests") && sql.includes("COUNT(*)")) {
        return {
          rows: [{ count: "5", oldest_started_at: oldestStartedAt }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });

    const db = { query: dbQuery } as unknown as Database;
    const provider = createProviderMock(quota);

    let caughtError: unknown;
    try {
      await processWithLlm(
        db,
        fileId,
        userId,
        "sample text",
        "exam.pdf",
        createLoggerMock(),
        provider,
      );
    } catch (error: unknown) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(RateLimitError);
    const rateLimitError = caughtError as RateLimitError;
    expect(rateLimitError.window).toBe("rpm");
    // ~40s remaining + 1s safety buffer => ~41_000ms
    expect(rateLimitError.retryAfterMs).toBeGreaterThanOrEqual(39_000);
    expect(rateLimitError.retryAfterMs).toBeLessThanOrEqual(43_000);
    expect(provider.processDocument).not.toHaveBeenCalled();

    const resetQuery = queries.find((q) => q.sql.includes("UPDATE files"));
    expect(resetQuery).toBeDefined();
    expect(resetQuery?.sql).toContain(
      "processing_attempts = GREATEST(0, COALESCE(processing_attempts, 1) - 1)",
    );
    expect(resetQuery?.params).toEqual([FileStatus.QUEUED, fileId]);
  });

  it("falls back to 60_000ms retryAfterMs when oldest_started_at is null or invalid", async () => {
    for (const badValue of [null, "not-a-timestamp"]) {
      const dbQuery = mock(async (sql: string) => {
        if (sql.includes("FROM llm_requests") && sql.includes("COUNT(*)")) {
          return {
            rows: [{ count: "5", oldest_started_at: badValue }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      });

      const db = { query: dbQuery } as unknown as Database;

      let caughtError: unknown;
      try {
        await processWithLlm(
          db,
          fileId,
          userId,
          "sample text",
          "exam.pdf",
          createLoggerMock(),
          createProviderMock(quota),
        );
      } catch (error: unknown) {
        caughtError = error;
      }

      expect(caughtError).toBeInstanceOf(RateLimitError);
      expect((caughtError as RateLimitError).retryAfterMs).toBe(60_000);
    }
  });

  it("clamps computed retryAfterMs to [1_000, 65_000] and computes it for TPM window", async () => {
    // 1. Nearly expired window (oldest 70s ago -> clamped up to 1_000ms) on TPM
    const expiredOldest = new Date(Date.now() - 70_000);
    const dbQueryLow = mock(async (sql: string) => {
      if (sql.includes("SUM(total_tokens)")) {
        return {
          rows: [{ tokens: "150000", oldest_started_at: expiredOldest.toISOString() }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM llm_requests")) {
        return { rows: [{ count: "1", oldest_started_at: expiredOldest }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });

    let lowErr: unknown;
    try {
      await processWithLlm(
        { query: dbQueryLow } as unknown as Database,
        fileId,
        userId,
        "sample text",
        "exam.pdf",
        createLoggerMock(),
        createProviderMock(quota),
      );
    } catch (error: unknown) {
      lowErr = error;
    }

    expect(lowErr).toBeInstanceOf(RateLimitError);
    expect((lowErr as RateLimitError).window).toBe("tpm");
    expect((lowErr as RateLimitError).retryAfterMs).toBe(1_000);

    // 2. Clock skew in the future (+30s -> clamped down to 65_000ms) on RPM
    const futureOldest = new Date(Date.now() + 30_000);
    const dbQueryHigh = mock(async (sql: string) => {
      if (sql.includes("FROM llm_requests")) {
        return { rows: [{ count: "5", oldest_started_at: futureOldest }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });

    let highErr: unknown;
    try {
      await processWithLlm(
        { query: dbQueryHigh } as unknown as Database,
        fileId,
        userId,
        "sample text",
        "exam.pdf",
        createLoggerMock(),
        createProviderMock(quota),
      );
    } catch (error: unknown) {
      highErr = error;
    }

    expect(highErr).toBeInstanceOf(RateLimitError);
    expect((highErr as RateLimitError).window).toBe("rpm");
    expect((highErr as RateLimitError).retryAfterMs).toBe(65_000);
  });

  it("leaves retryAfterMs undefined for RPD window and still decrements processing_attempts", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const dbQuery = mock(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("date_trunc('day', now())")) {
        return { rows: [{ count: "20" }], rowCount: 1 };
      }
      if (sql.includes("FROM llm_requests")) {
        return { rows: [{ count: "1", oldest_started_at: null }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });

    let caughtError: unknown;
    try {
      await processWithLlm(
        { query: dbQuery } as unknown as Database,
        fileId,
        userId,
        "sample text",
        "exam.pdf",
        createLoggerMock(),
        createProviderMock(quota),
      );
    } catch (error: unknown) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(RateLimitError);
    expect((caughtError as RateLimitError).window).toBe("rpd");
    expect((caughtError as RateLimitError).retryAfterMs).toBeUndefined();

    const resetQuery = queries.find((q) => q.sql.includes("UPDATE files"));
    expect(resetQuery?.sql).toContain(
      "processing_attempts = GREATEST(0, COALESCE(processing_attempts, 1) - 1)",
    );
  });
});

describe("llm-processor multimodal routing & vision guards (unit)", () => {
  const fileId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  const attemptId = "33333333-3333-4333-8333-333333333333";

  it("marks file FAILED_TERMINAL with VISION_UNSUPPORTED when provider lacks processMultimodalDocument", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const dbQuery = mock(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    });
    const db = { query: dbQuery } as unknown as Database;

    const textOnlyProvider: LLMProvider = {
      provider: LLMProviderType.LOCAL,
      model: "llama3.2",
      getQuota: () => null,
      processDocument: mock(async () => {
        throw new Error("processDocument must not be called for multimodal categories");
      }),
    };

    let caughtError: unknown;
    try {
      await processWithLlm(
        db,
        fileId,
        userId,
        "",
        "scan.png",
        createLoggerMock(),
        textOnlyProvider,
        {
          attemptId,
          documentCategory: DocumentCategory.IMAGE,
          multimodal: {
            buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            mimeType: "image/png",
            documentCategory: DocumentCategory.IMAGE,
          },
        },
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(VisionUnsupportedError);
    expect((caughtError as VisionUnsupportedError).code).toBe(VISION_UNSUPPORTED_ERROR_CODE);
    expect(textOnlyProvider.processDocument).not.toHaveBeenCalled();

    const failUpdate = queries.find((q) => q.sql.includes("UPDATE files"));
    expect(failUpdate?.params).toEqual([
      FileStatus.FAILED_TERMINAL,
      VISION_UNSUPPORTED_ERROR_CODE,
      fileId,
      attemptId,
    ]);
    expect(queries.some((q) => q.sql.includes("INSERT INTO llm_requests"))).toBe(false);
  });

  it("routes HYBRID_PDF to processMultimodalDocument with supplementary text and logs documentCategory", async () => {
    const client = {
      query: mock(async (sql: string) => {
        if (sql.includes("RETURNING id")) {
          return { rows: [{ id: "44444444-4444-4444-8444-444444444444" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };
    const db = {
      connect: mock(async () => client),
      query: mock(async (sql: string) => {
        if (sql.includes("INSERT INTO llm_requests")) {
          return { rows: [{ id: "55555555-5555-4555-8555-555555555555" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    } as unknown as Database;

    const processMultimodalDocument = mock(async () => ({
      model: "mock-vision",
      prompt_version: "v1",
      normalizer_version: "v1",
      data: {
        collection_date: "2026-12-15",
        lab_name: "Binderlex Vision Lab",
        observations: [],
      },
    }));
    const provider: LLMProvider = {
      provider: LLMProviderType.MOCK,
      model: "mock-vision",
      getQuota: () => null,
      processDocument: mock(async () => {
        throw new Error("should not call processDocument");
      }),
      processMultimodalDocument,
    };

    const logger = createLoggerMock();
    const buffer = Buffer.from("%PDF-1.4 hybrid");

    await processWithLlm(
      db,
      fileId,
      userId,
      "Partial embedded text",
      "hybrid.pdf",
      logger,
      provider,
      {
        attemptId,
        documentCategory: DocumentCategory.HYBRID_PDF,
        multimodal: {
          buffer,
          mimeType: "application/pdf",
          documentCategory: DocumentCategory.HYBRID_PDF,
        },
      },
    );

    expect(provider.processDocument).not.toHaveBeenCalled();
    expect(processMultimodalDocument).toHaveBeenCalledWith({
      buffer,
      mimeType: "application/pdf",
      fileName: "hybrid.pdf",
      extractedText: "Partial embedded text",
      documentCategory: DocumentCategory.HYBRID_PDF,
    });
    expect(logger.info).toHaveBeenCalledWith(
      "Report and observations persisted",
      expect.objectContaining({
        fileId,
        documentCategory: DocumentCategory.HYBRID_PDF,
      }),
    );
  });
});
