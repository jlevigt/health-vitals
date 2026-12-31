/**
 * Process File Integration Tests
 *
 * Deterministic worker pipeline tests using real PostgreSQL, real `pdf-parse`,
 * in-memory StorageClient fake, MockLLMProvider, and programmatic synthetic PDFs.
 * Real Gemini model accuracy evaluations live separately in `tests/evals/`.
 */

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { FileStatus } from "@health-vitals/contracts";
import { Buckets, type LLMProvider } from "@health-vitals/platform";
import {
  buildMultiPageNoisyLabReportPdf,
  buildPasswordProtectedPdf,
  buildScannedImageOnlyPdf,
  buildStandardLabReportPdf,
} from "../../../../tests/fixtures/pdfs/index.ts";
import type { JobContext } from "../../src/consumers/ai-extraction/handler.ts";
import { processFileJob } from "../../src/consumers/ai-extraction/handler.ts";
import {
  cleanupTestUser,
  closeTestDb,
  createInMemoryStorage,
  createMockLlmProvider,
  createMockLogger,
  createTestFile,
  createTestUser,
  getFileErrorCode,
  getFileStatus,
  getObservationsByReportId,
  getReportByFileId,
  getTestDb,
  type TestUser,
} from "./helpers.ts";

describe("Process File Integration (Synthetic PDFs + Mock LLM)", () => {
  let testUser: TestUser;

  const db = getTestDb();
  const storage = createInMemoryStorage();
  const logger = createMockLogger();

  const createContext = (): JobContext => ({
    db,
    storage,
    logger,
    llmProvider: createMockLlmProvider(),
  });

  beforeAll(async () => {
    testUser = await createTestUser(db);
  });

  afterAll(async () => {
    await cleanupTestUser(db, testUser.id);
    await closeTestDb();
  });

  it("processes a standard synthetic lab report PDF end-to-end with MockLLMProvider", async () => {
    const file = await createTestFile(db, testUser.id, {
      status: FileStatus.QUEUED,
      filename: "standard-lab-report.pdf",
    });

    await storage.uploadFile(
      Buckets.UPLOADS,
      file.object_key,
      buildStandardLabReportPdf("integration-standard"),
      "application/pdf",
    );

    await processFileJob(
      {
        file_id: file.id,
        object_key: file.object_key,
        user_id: testUser.id,
        enqueued_at: new Date().toISOString(),
      },
      createContext(),
    );

    expect(await getFileStatus(db, file.id)).toBe(FileStatus.SUCCEEDED);

    const report = await getReportByFileId(db, file.id);
    expect(report).not.toBeNull();
    if (!report) throw new Error("Expected report");

    const observations = await getObservationsByReportId(db, report.id);
    expect(observations.length).toBeGreaterThan(0);
  });

  it("processes a multi-page noisy clinical PDF end-to-end with MockLLMProvider", async () => {
    const file = await createTestFile(db, testUser.id, {
      status: FileStatus.QUEUED,
      filename: "multipage-noisy-report.pdf",
    });

    await storage.uploadFile(
      Buckets.UPLOADS,
      file.object_key,
      buildMultiPageNoisyLabReportPdf(),
      "application/pdf",
    );

    await processFileJob(
      {
        file_id: file.id,
        object_key: file.object_key,
        user_id: testUser.id,
        enqueued_at: new Date().toISOString(),
      },
      createContext(),
    );

    expect(await getFileStatus(db, file.id)).toBe(FileStatus.SUCCEEDED);

    const report = await getReportByFileId(db, file.id);
    expect(report).not.toBeNull();
    if (!report) throw new Error("Expected report");

    const observations = await getObservationsByReportId(db, report.id);
    expect(observations.length).toBeGreaterThan(0);
  });

  it("routes scanned image-only PDFs through multimodal extraction with MockLLMProvider", async () => {
    const file = await createTestFile(db, testUser.id, {
      status: FileStatus.QUEUED,
      filename: "scanned-image-only.pdf",
    });

    await storage.uploadFile(
      Buckets.UPLOADS,
      file.object_key,
      buildScannedImageOnlyPdf(),
      "application/pdf",
    );

    await processFileJob(
      {
        file_id: file.id,
        object_key: file.object_key,
        user_id: testUser.id,
        enqueued_at: new Date().toISOString(),
      },
      createContext(),
    );

    expect(await getFileStatus(db, file.id)).toBe(FileStatus.SUCCEEDED);

    const report = await getReportByFileId(db, file.id);
    expect(report).not.toBeNull();
    if (!report) throw new Error("Expected report");

    const observations = await getObservationsByReportId(db, report.id);
    expect(observations.length).toBeGreaterThan(0);
  });

  it("marks scanned image-only PDFs as FAILED_TERMINAL with VISION_UNSUPPORTED when provider lacks vision", async () => {
    const file = await createTestFile(db, testUser.id, {
      status: FileStatus.QUEUED,
      filename: "scanned-no-vision.pdf",
    });

    await storage.uploadFile(
      Buckets.UPLOADS,
      file.object_key,
      buildScannedImageOnlyPdf(),
      "application/pdf",
    );

    const mockProvider = createMockLlmProvider();
    const textOnlyProvider: LLMProvider = {
      provider: mockProvider.provider,
      model: mockProvider.model,
      getQuota: () => mockProvider.getQuota(),
      processDocument: (text, fileName) => mockProvider.processDocument(text, fileName),
    };

    await expect(
      processFileJob(
        {
          file_id: file.id,
          object_key: file.object_key,
          user_id: testUser.id,
          enqueued_at: new Date().toISOString(),
        },
        {
          db,
          storage,
          logger,
          llmProvider: textOnlyProvider,
        },
      ),
    ).rejects.toThrow();

    expect(await getFileStatus(db, file.id)).toBe(FileStatus.FAILED_TERMINAL);
    expect(await getFileErrorCode(db, file.id)).toBe("VISION_UNSUPPORTED");
  });

  it("marks password-protected PDFs as FAILED_RETRYABLE with PDF_PARSE_ERROR", async () => {
    const file = await createTestFile(db, testUser.id, {
      status: FileStatus.QUEUED,
      filename: "password-protected.pdf",
    });

    await storage.uploadFile(
      Buckets.UPLOADS,
      file.object_key,
      buildPasswordProtectedPdf(),
      "application/pdf",
    );

    await expect(
      processFileJob(
        {
          file_id: file.id,
          object_key: file.object_key,
          user_id: testUser.id,
          enqueued_at: new Date().toISOString(),
        },
        createContext(),
      ),
    ).rejects.toThrow();

    expect(await getFileStatus(db, file.id)).toBe(FileStatus.FAILED_RETRYABLE);
    expect(await getFileErrorCode(db, file.id)).toBe("PDF_PARSE_ERROR");
  });
});
