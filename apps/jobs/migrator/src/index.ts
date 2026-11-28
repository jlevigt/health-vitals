import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketCorsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { type MigratorEnv, parseMigratorEnv } from "@health-vitals/platform/config/env";
import { createLogger, type Logger } from "@health-vitals/platform/logger";
import { Client } from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const MIGRATOR_ADVISORY_LOCK_ID = 1769100000000;

/**
 * Immutable historical migrations that were applied to production with outer
 * `BEGIN;` / `COMMIT;` statements before the migrator enforced per-file
 * transaction wrapping. Their files on disk must NEVER be edited so SHA-256
 * checksums stay identical; only their outer wrapper is stripped in memory
 * immediately before execution.
 */
export const LEGACY_WRAPPED_MIGRATIONS = new Set<string>([
  "1737210000000_users_auth.sql",
  "1769100000000_add_files_table.sql",
  "1769100100000_add_domain_tables.sql",
  "1769100200000_add_llm_requests_table.sql",
]);

/**
 * Calculate SHA-256 checksum of exact raw migration file contents.
 */
export function calculateChecksum(content: string): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * Strip comments, single-quoted string literals, and dollar-quoted blocks
 * (e.g., `DO $$ BEGIN ... END $$;`) so top-level transaction control keywords
 * can be detected accurately without false positives on PL/pgSQL blocks.
 */
function stripNonTopLevelSql(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g, " ")
    .replace(/'(?:''|[^'])*'/g, " ");
}

const TOP_LEVEL_TXN_REGEX = /\b(BEGIN|START\s+TRANSACTION|COMMIT|ROLLBACK)\b/i;

/**
 * Prepare migration SQL for execution inside the migrator's per-file transaction.
 *
 * - For the 4 immutable legacy files, strips only the outer leading `BEGIN;`
 *   and trailing `COMMIT;` in memory while preserving the unmodified file bytes
 *   used for SHA-256 checksum computation.
 * - For all new migrations, fails fast if manual transaction control statements
 *   (`BEGIN`, `START TRANSACTION`, `COMMIT`, `ROLLBACK`) are present at top level.
 */
export function prepareMigrationSql(filename: string, rawSql: string): string {
  let executableSql = rawSql;

  if (LEGACY_WRAPPED_MIGRATIONS.has(filename)) {
    executableSql = executableSql
      .replace(/^\s*(?:--[^\n]*\n\s*)*BEGIN\s*;/i, "")
      .replace(/COMMIT\s*;\s*(?:--[^\n]*\n\s*)*$/i, "")
      .trim();
  }

  const sanitized = stripNonTopLevelSql(executableSql);
  const match = sanitized.match(TOP_LEVEL_TXN_REGEX);

  if (match) {
    throw new Error(
      `Migration "${filename}" contains manual transaction control statement "${match[0]}". ` +
        `Remove top-level BEGIN/COMMIT/ROLLBACK statements; the migrator manages per-file transactions automatically.`,
    );
  }

  return executableSql;
}

/**
 * Enforce Neon direct (unpooled) connection strings in production because
 * session-level advisory locks and schema DDL are unsafe over PgBouncer
 * transaction pooling (`-pooler` endpoints).
 */
export function assertDirectConnectionInProduction(databaseUrl: string, nodeEnv: string): void {
  if (nodeEnv !== "production") {
    return;
  }

  let hostname: string;
  try {
    hostname = new URL(databaseUrl).hostname;
  } catch {
    throw new Error("Invalid DATABASE_URL format for production migration.");
  }

  if (hostname.includes("-pooler")) {
    throw new Error(
      `Production migrations must use a direct (unpooled) PostgreSQL connection string, ` +
        `not a pooled "-pooler" endpoint (hostname: ${hostname}).`,
    );
  }
}

function isS3NotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err.name === "NotFound" || err.$metadata?.httpStatusCode === 404;
}

function getErrorName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = (error as { name?: unknown }).name;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export async function initStorage(migratorEnv: MigratorEnv, logger: Logger): Promise<void> {
  if (!migratorEnv.MIGRATOR_INIT_STORAGE) {
    logger.info("Skipping storage bucket initialization (MIGRATOR_INIT_STORAGE=false)");
    return;
  }

  const endpoint = migratorEnv.STORAGE_ENDPOINT;
  const region = migratorEnv.STORAGE_REGION;
  const accessKeyId = migratorEnv.STORAGE_ACCESS_KEY;
  const secretAccessKey = migratorEnv.STORAGE_SECRET_KEY;

  if (!endpoint || !region || !accessKeyId || !secretAccessKey) {
    throw new Error("Storage credentials are required when MIGRATOR_INIT_STORAGE is enabled");
  }

  const bucketName = migratorEnv.STORAGE_BUCKET;

  logger.info("Connecting to storage for bucket initialization", { endpoint, bucket: bucketName });

  const s3 = new S3Client({
    endpoint,
    region,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    forcePathStyle: true,
  });

  try {
    try {
      await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
      logger.info("Storage bucket already exists", { bucket: bucketName });
    } catch (error: unknown) {
      if (isS3NotFoundError(error)) {
        logger.info("Creating storage bucket", { bucket: bucketName });
        await s3.send(new CreateBucketCommand({ Bucket: bucketName }));
        logger.info("Storage bucket created", { bucket: bucketName });
      } else {
        throw error;
      }
    }

    try {
      logger.info("Applying CORS policy to storage bucket", { bucket: bucketName });
      await s3.send(
        new PutBucketCorsCommand({
          Bucket: bucketName,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedHeaders: ["*"],
                AllowedMethods: ["PUT", "POST", "GET", "HEAD"],
                AllowedOrigins: ["*"],
                ExposeHeaders: ["ETag"],
                MaxAgeSeconds: 3000,
              },
            ],
          },
        }),
      );
      logger.info("Storage bucket CORS policy applied", { bucket: bucketName });
    } catch (corsError: unknown) {
      if (getErrorName(corsError) === "NotImplemented") {
        logger.info(
          "CORS policy not supported by storage provider (NotImplemented); configure CORS via server environment.",
        );
      } else {
        logger.warn("Failed to set storage bucket CORS policy", {
          bucket: bucketName,
          message: getErrorMessage(corsError),
        });
      }
    }
  } catch (error: unknown) {
    logger.error("Error initializing storage", {
      bucket: bucketName,
      message: getErrorMessage(error),
    });
    // Do not block migrations if local storage initialization fails
  }
}

export interface RunMigrationsOptions {
  databaseUrl: string;
  migrationsDir: string;
  nodeEnv: string;
  logger: Logger;
}

export interface RunMigrationsResult {
  applied: string[];
  skipped: number;
  durationMs: number;
}

interface PlannedMigration {
  file: string;
  checksum: string;
  executableSql: string;
}

async function ensureMigrationsTable(client: Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS migrations (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      checksum CHAR(64) NOT NULL,
      run_at TIMESTAMP DEFAULT NOW()
    );
  `);

  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'migrations' AND column_name = 'checksum'
      ) THEN
        ALTER TABLE migrations ADD COLUMN checksum CHAR(64);
      END IF;
    END $$;
  `);
}

async function verifyAndPlanMigrations(
  client: Client,
  migrationsDir: string,
  files: string[],
  appliedMigrations: Map<string, string | null>,
  logger: Logger,
): Promise<{ pending: PlannedMigration[]; skipped: number }> {
  const pending: PlannedMigration[] = [];
  let skipped = 0;

  for (const file of files) {
    const filePath = path.join(migrationsDir, file);
    const rawSql = fs.readFileSync(filePath, "utf-8");
    const currentChecksum = calculateChecksum(rawSql);

    if (!appliedMigrations.has(file)) {
      pending.push({
        file,
        checksum: currentChecksum,
        executableSql: prepareMigrationSql(file, rawSql),
      });
      continue;
    }

    const storedChecksum = appliedMigrations.get(file);
    if (storedChecksum) {
      if (storedChecksum.trim() !== currentChecksum) {
        logger.error("Migration checksum divergence detected", {
          file,
          storedChecksum: storedChecksum.trim(),
          currentChecksum,
        });
        throw new Error(`Migration checksum mismatch for ${file}`);
      }
    } else {
      logger.info("Backfilling missing checksum for applied migration", { file });
      await client.query("UPDATE migrations SET checksum = $1 WHERE name = $2", [
        currentChecksum,
        file,
      ]);
    }

    skipped++;
  }

  return { pending, skipped };
}

async function applySingleMigration(
  client: Client,
  migration: PlannedMigration,
  logger: Logger,
): Promise<void> {
  logger.info("Applying migration", { file: migration.file });
  await client.query("BEGIN");

  try {
    await client.query(migration.executableSql);
    await client.query("INSERT INTO migrations (name, checksum) VALUES ($1, $2)", [
      migration.file,
      migration.checksum,
    ]);
    await client.query("COMMIT");
  } catch (error: unknown) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors if connection already dropped
    }
    logger.error("Migration failed; rolled back transaction", {
      file: migration.file,
      message: getErrorMessage(error),
    });
    throw error;
  }
}

export async function runMigrations(options: RunMigrationsOptions): Promise<RunMigrationsResult> {
  const { databaseUrl, migrationsDir, nodeEnv, logger } = options;
  const startedAt = Date.now();

  assertDirectConnectionInProduction(databaseUrl, nodeEnv);

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const client = new Client({
    connectionString: databaseUrl,
  });

  let lockAcquired = false;

  try {
    await client.connect();
    logger.info("Starting database migrations", {
      migrationsDir,
      fileCount: files.length,
    });

    // Acquire session-level advisory lock so it remains held across all
    // per-file transactions until explicitly unlocked (or connection closes).
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATOR_ADVISORY_LOCK_ID]);
    lockAcquired = true;

    await ensureMigrationsTable(client);

    const { rows: appliedRows } = await client.query<{
      name: string;
      checksum: string | null;
    }>("SELECT name, checksum FROM migrations");
    const appliedMigrations = new Map(appliedRows.map((row) => [row.name, row.checksum]));

    // Phase 1: Verify ALL already-applied checksums and validate ALL pending SQL
    const { pending, skipped } = await verifyAndPlanMigrations(
      client,
      migrationsDir,
      files,
      appliedMigrations,
      logger,
    );

    // Phase 2: Execute each pending migration + control-table insert atomically
    const applied: string[] = [];
    for (const migration of pending) {
      await applySingleMigration(client, migration, logger);
      applied.push(migration.file);
    }

    const durationMs = Date.now() - startedAt;

    if (applied.length > 0) {
      logger.info("Database migrations completed", {
        appliedCount: applied.length,
        skippedCount: skipped,
        applied,
        durationMs,
      });
    } else {
      logger.info("Database is already up to date", {
        skippedCount: skipped,
        durationMs,
      });
    }

    return { applied, skipped, durationMs };
  } finally {
    if (lockAcquired) {
      try {
        await client.query("SELECT pg_advisory_unlock($1)", [MIGRATOR_ADVISORY_LOCK_ID]);
      } catch {
        // Postgres releases session advisory locks automatically on disconnect
      }
    }
    await client.end();
  }
}

async function main(): Promise<void> {
  const logger = createLogger({ name: "migrator" });

  try {
    const migratorEnv = parseMigratorEnv();
    const migrationsDir =
      migratorEnv.MIGRATIONS_DIR || path.join(__dirname, "../../../../database/migrations");

    await initStorage(migratorEnv, logger);
    await runMigrations({
      databaseUrl: migratorEnv.DATABASE_URL,
      migrationsDir,
      nodeEnv: migratorEnv.NODE_ENV,
      logger,
    });
  } catch (error: unknown) {
    logger.error("Migrator execution failed", { message: getErrorMessage(error) });
    process.exit(1);
  }
}

if (import.meta.main) {
  main();
}
