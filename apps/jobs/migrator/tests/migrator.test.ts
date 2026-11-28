import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertDirectConnectionInProduction,
  calculateChecksum,
  LEGACY_WRAPPED_MIGRATIONS,
  prepareMigrationSql,
} from "../src/index.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoMigrationsDir = path.resolve(__dirname, "../../../../database/migrations");

describe("Migrator SQL preparation & safety guards", () => {
  describe("assertDirectConnectionInProduction", () => {
    it("allows Neon direct (unpooled) hostnames in production", () => {
      expect(() =>
        assertDirectConnectionInProduction(
          "postgres://user:pass@ep-green-meadow-123456.us-east-1.aws.neon.tech/neondb?sslmode=require",
          "production",
        ),
      ).not.toThrow();
    });

    it("rejects Neon pooled (-pooler) hostnames in production", () => {
      expect(() =>
        assertDirectConnectionInProduction(
          "postgres://user:pass@ep-green-meadow-123456-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require",
          "production",
        ),
      ).toThrow("direct (unpooled)");
    });

    it("allows any valid URL outside production", () => {
      expect(() =>
        assertDirectConnectionInProduction(
          "postgres://user:pass@ep-test-pooler.neon.tech/dev",
          "development",
        ),
      ).not.toThrow();
    });

    it("rejects malformed DATABASE_URL in production", () => {
      expect(() => assertDirectConnectionInProduction("not-a-valid-url", "production")).toThrow(
        "Invalid DATABASE_URL",
      );
    });
  });

  describe("prepareMigrationSql", () => {
    it("strips outer BEGIN/COMMIT in memory for the 4 immutable legacy files without altering raw checksums", () => {
      for (const file of LEGACY_WRAPPED_MIGRATIONS) {
        const rawSql = fs.readFileSync(path.join(repoMigrationsDir, file), "utf-8");
        const rawChecksum = calculateChecksum(rawSql);

        // Verify legacy file on disk still starts with BEGIN; and ends with COMMIT;
        expect(rawSql.trim().startsWith("BEGIN;")).toBe(true);
        expect(rawSql.trim().endsWith("COMMIT;")).toBe(true);
        expect(rawChecksum).toHaveLength(64);

        const executableSql = prepareMigrationSql(file, rawSql);
        expect(executableSql).not.toMatch(/^\s*BEGIN\s*;/i);
        expect(executableSql).not.toMatch(/COMMIT\s*;\s*$/i);
        expect(executableSql.length).toBeGreaterThan(20);
      }
    });

    it("accepts clean new migration SQL including PL/pgSQL DO $$ BEGIN ... END $$; blocks", () => {
      const validSql = `
        -- Add optional processing lease columns
        ALTER TABLE files ADD COLUMN IF NOT EXISTS processing_attempt_id UUID;

        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_files_attempt') THEN
            CREATE INDEX idx_files_attempt ON files(processing_attempt_id);
          END IF;
        END $$;
      `;

      const prepared = prepareMigrationSql("1800000000000_add_leases.sql", validSql);
      expect(prepared).toBe(validSql);
    });

    it("rejects new migration files containing top-level BEGIN or COMMIT statements", () => {
      const wrappedSql = `
        BEGIN;
        ALTER TABLE files ADD COLUMN IF NOT EXISTS test_col TEXT;
        COMMIT;
      `;

      expect(() => prepareMigrationSql("1800000000001_bad_migration.sql", wrappedSql)).toThrow(
        'contains manual transaction control statement "BEGIN"',
      );
    });

    it("rejects new migration files containing top-level START TRANSACTION or ROLLBACK", () => {
      expect(() =>
        prepareMigrationSql("1800000000002_start_txn.sql", "START TRANSACTION; SELECT 1;"),
      ).toThrow("START TRANSACTION");

      expect(() =>
        prepareMigrationSql("1800000000003_rollback.sql", "SELECT 1; ROLLBACK;"),
      ).toThrow("ROLLBACK");
    });

    it("validates every SQL file currently in database/migrations/", () => {
      const files = fs
        .readdirSync(repoMigrationsDir)
        .filter((file) => file.endsWith(".sql"))
        .sort();

      expect(files.length).toBeGreaterThanOrEqual(4);

      for (const file of files) {
        const rawSql = fs.readFileSync(path.join(repoMigrationsDir, file), "utf-8");
        expect(() => prepareMigrationSql(file, rawSql)).not.toThrow();
      }
    });
  });
});
