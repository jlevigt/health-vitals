/**
 * Test Helpers for Worker Tests
 *
 * Shared utilities for setting up test data, mocking dependencies,
 * and cleaning up after tests.
 */

import { randomUUID } from "node:crypto";
import {
  createDbPool,
  createLLMProvider,
  createLogger,
  createStorageClient,
  type Database,
  FileStatus,
  type LLMProvider,
  type Logger,
  MockLLMProvider,
  type StorageClient,
} from "@health-vitals/platform";
import { workerEnv as env } from "@health-vitals/platform/config/env";
import type { JobContext } from "../../src/consumers/ai-extraction/handler.ts";

// === Database ===
let _testDb: Database | null = null;

export function getTestDb(): Database {
  if (!_testDb) {
    _testDb = createDbPool({
      connectionString: env.DATABASE_URL,
    });
  }
  return _testDb;
}

export async function closeTestDb(): Promise<void> {
  if (_testDb) {
    await _testDb.end();
    _testDb = null;
  }
}

// === Storage ===
let _testStorage: StorageClient | null = null;

export function getTestStorage(): StorageClient {
  if (!_testStorage) {
    _testStorage = createStorageClient({
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      accessKeyId: env.STORAGE_ACCESS_KEY,
      secretAccessKey: env.STORAGE_SECRET_KEY,
      forcePathStyle: true,
      bucket: env.STORAGE_BUCKET,
    });
  }
  return _testStorage;
}

// === Logger ===
export function createMockLogger(): Logger {
  return createLogger({ name: "test", level: "silent" });
}

// === LLM Providers ===
export function createMockLlmProvider(): LLMProvider {
  return new MockLLMProvider();
}

export function createRealLlmProvider(logger: Logger): LLMProvider {
  return createLLMProvider(
    {
      provider: env.LLM_PROVIDER,
      geminiApiKey: env.GEMINI_API_KEY,
      geminiModel: env.GEMINI_MODEL,
      ollamaBaseUrl: env.OLLAMA_BASE_URL,
      ollamaModel: env.OLLAMA_MODEL,
    },
    logger,
  );
}

// === Job Context Factory ===
export function createTestJobContext(options?: { useMockLlm?: boolean }): JobContext {
  const logger = createMockLogger();
  return {
    db: getTestDb(),
    storage: getTestStorage(),
    logger,
    llmProvider:
      options?.useMockLlm !== false ? createMockLlmProvider() : createRealLlmProvider(logger),
  };
}

// === Test Data Factories ===
export interface TestUser {
  id: string;
  email: string;
}

export async function createTestUser(db: Database): Promise<TestUser> {
  const email = `test_${Date.now()}_${randomUUID().slice(0, 8)}@example.com`;
  const result = await db.query(
    `INSERT INTO users (email, password_hash, is_active) 
     VALUES ($1, 'test_hash', true) 
     RETURNING id`,
    [email],
  );
  return { id: result.rows[0].id, email };
}

export interface TestFile {
  id: string;
  object_key: string;
  original_filename: string;
}

export async function createTestFile(
  db: Database,
  userId: string,
  options?: {
    status?: (typeof FileStatus)[keyof typeof FileStatus];
    filename?: string;
  },
): Promise<TestFile> {
  const filename = options?.filename ?? "test_report.pdf";
  const objectKey = `${userId}/${Date.now()}_${filename}`;
  const status = options?.status ?? FileStatus.QUEUED;

  const result = await db.query(
    `INSERT INTO files (user_id, original_filename, object_key, size_bytes, status)
     VALUES ($1, $2, $3, 1024, $4)
     RETURNING id`,
    [userId, filename, objectKey, status],
  );

  return {
    id: result.rows[0].id,
    object_key: objectKey,
    original_filename: filename,
  };
}

// === Cleanup ===
export async function cleanupTestUser(db: Database, userId: string): Promise<void> {
  // CASCADE will handle files, reports, observations
  await db.query("DELETE FROM users WHERE id = $1", [userId]);
}

export async function cleanupTestFile(db: Database, fileId: string): Promise<void> {
  await db.query("DELETE FROM files WHERE id = $1", [fileId]);
}

// === Assertions Helpers ===
export async function getFileStatus(db: Database, fileId: string): Promise<string | null> {
  const result = await db.query("SELECT status FROM files WHERE id = $1", [fileId]);
  return result.rows[0]?.status ?? null;
}

export interface TestReportRow {
  id: string;
  file_id: string;
  collection_date: Date;
  lab_name: string | null;
  created_at: Date;
}

export interface TestObservationRow {
  id: string;
  report_id: string;
  observation_id: string;
  raw_name: string;
  raw_value: string;
  raw_unit: string | null;
  normalized_value: string | null;
  reference_low: string | null;
  reference_high: string | null;
  created_at: Date;
}

export async function getReportByFileId(
  db: Database,
  fileId: string,
): Promise<TestReportRow | null> {
  const result = await db.query<TestReportRow>("SELECT * FROM reports WHERE file_id = $1", [
    fileId,
  ]);
  return result.rows[0] ?? null;
}

export async function getObservationsByReportId(
  db: Database,
  reportId: string,
): Promise<TestObservationRow[]> {
  const result = await db.query<TestObservationRow>(
    "SELECT * FROM observations WHERE report_id = $1",
    [reportId],
  );
  return result.rows;
}

// === PDF Fixture Path ===
// Note: This assumes tests are run from packages/worker directory
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PDF_FIXTURE_PATH = resolve(
  __dirname,
  "./fixtures/Resultado_LABORATORIO CLEMENTINO FRAGA_70005839058701.pdf",
);
