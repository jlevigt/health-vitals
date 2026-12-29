/**
 * Test Helpers for Worker Integration Tests
 *
 * Shared utilities for setting up test data, in-memory fakes, and cleanup.
 * Environment parsing is lazy inside `getTestDb()` so importing pure helpers
 * never triggers import-time `workerEnv` side effects.
 */

import { randomUUID } from "node:crypto";
import {
  createDbPool,
  createLogger,
  type Database,
  FileStatus,
  type LLMProvider,
  type Logger,
  MockLLMProvider,
  type StorageClient,
} from "@health-vitals/platform";
import { parseWorkerEnv } from "@health-vitals/platform/config/env";
import type { JobContext } from "../../src/consumers/ai-extraction/handler.ts";

// === Database (lazy env parsing) ===
let _testDb: Database | null = null;

export function getTestDb(): Database {
  if (!_testDb) {
    const env = parseWorkerEnv();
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

// === In-Memory Storage Fake ===
export function createInMemoryStorage(): StorageClient {
  const objects = new Map<string, Buffer>();
  const toKey = (bucket: string, key: string) => `${bucket}/${key}`;

  return {
    async uploadFile(bucket: string, key: string, body: Buffer): Promise<void> {
      objects.set(toKey(bucket, key), Buffer.from(body));
    },
    async getFile(bucket: string, key: string): Promise<Buffer> {
      const entry = objects.get(toKey(bucket, key));
      if (!entry) {
        throw new Error(`Object not found in in-memory storage: ${bucket}/${key}`);
      }
      return Buffer.from(entry);
    },
    async deleteFile(bucket: string, key: string): Promise<void> {
      objects.delete(toKey(bucket, key));
    },
    async listFiles(bucket: string, prefix = ""): Promise<string[]> {
      const bucketPrefix = `${bucket}/`;
      const results: string[] = [];
      for (const fullKey of objects.keys()) {
        if (fullKey.startsWith(bucketPrefix)) {
          const key = fullKey.slice(bucketPrefix.length);
          if (key.startsWith(prefix)) {
            results.push(key);
          }
        }
      }
      return results.sort();
    },
    async getSignedUploadUrl(bucket: string, key: string): Promise<string> {
      return `http://in-memory.storage.test/${bucket}/${key}?op=put`;
    },
    async getSignedDownloadUrl(bucket: string, key: string): Promise<string> {
      return `http://in-memory.storage.test/${bucket}/${key}?op=get`;
    },
    async checkConnection(): Promise<boolean> {
      return true;
    },
  };
}

// === Logger & Mock LLM ===
export function createMockLogger(): Logger {
  return createLogger({ name: "test", level: "silent" });
}

export function createMockLlmProvider(): LLMProvider {
  return new MockLLMProvider();
}

// === Job Context Factory ===
export function createTestJobContext(storage: StorageClient = createInMemoryStorage()): JobContext {
  return {
    db: getTestDb(),
    storage,
    logger: createMockLogger(),
    llmProvider: createMockLlmProvider(),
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
  const objectKey = `${userId}/${Date.now()}_${randomUUID().slice(0, 6)}_${filename}`;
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

export async function getFileErrorCode(db: Database, fileId: string): Promise<string | null> {
  const result = await db.query("SELECT error_code FROM files WHERE id = $1", [fileId]);
  return result.rows[0]?.error_code ?? null;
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
