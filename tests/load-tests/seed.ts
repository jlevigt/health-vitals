import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Database, StorageClient } from "../../packages/platform/src/index.ts";

export interface SeededAuthUser {
  id: string;
  email: string;
  password: string;
  refreshCookie: string;
}

export interface SeededReadUser {
  id: string;
  email: string;
  accessToken: string;
  reportIds: string[];
}

export interface SeededUploadUser {
  id: string;
  email: string;
  accessToken: string;
}

export interface SeedManifest {
  runId: string;
  authUsers: SeededAuthUser[];
  readUsers: SeededReadUser[];
  uploadUsers: SeededUploadUser[];
  categories: string[];
  allUserIds: string[];
}

interface BiomarkerSeed {
  category: string;
  displayName: string;
  canonicalName: string;
  rawName: string;
  rawUnit: string;
  baseUnit: string;
  baseValue: number;
  low: number;
  high: number;
}

const BIOMARKERS: BiomarkerSeed[] = [
  {
    category: "lipid_panel",
    displayName: "Lipid Panel",
    canonicalName: "total_cholesterol",
    rawName: "Colesterol Total",
    rawUnit: "mg/dL",
    baseUnit: "mg_dl",
    baseValue: 182,
    low: 120,
    high: 200,
  },
  {
    category: "lipid_panel",
    displayName: "Lipid Panel",
    canonicalName: "hdl_cholesterol",
    rawName: "HDL Colesterol",
    rawUnit: "mg/dL",
    baseUnit: "mg_dl",
    baseValue: 52,
    low: 40,
    high: 60,
  },
  {
    category: "lipid_panel",
    displayName: "Lipid Panel",
    canonicalName: "ldl_cholesterol",
    rawName: "LDL Colesterol",
    rawUnit: "mg/dL",
    baseUnit: "mg_dl",
    baseValue: 108,
    low: 50,
    high: 130,
  },
  {
    category: "glucose_metabolism",
    displayName: "Glucose Metabolism",
    canonicalName: "glucose",
    rawName: "Glicose",
    rawUnit: "mg/dL",
    baseUnit: "mg_dl",
    baseValue: 94,
    low: 70,
    high: 99,
  },
  {
    category: "glucose_metabolism",
    displayName: "Glucose Metabolism",
    canonicalName: "hba1c",
    rawName: "Hemoglobina Glicada",
    rawUnit: "%",
    baseUnit: "percent",
    baseValue: 5.3,
    low: 4.0,
    high: 5.6,
  },
  {
    category: "glucose_metabolism",
    displayName: "Glucose Metabolism",
    canonicalName: "insulin",
    rawName: "Insulina",
    rawUnit: "uUI/mL",
    baseUnit: "uui_ml",
    baseValue: 7.4,
    low: 2.6,
    high: 24.9,
  },
  {
    category: "hematology",
    displayName: "Hematology",
    canonicalName: "hemoglobin",
    rawName: "Hemoglobina",
    rawUnit: "g/dL",
    baseUnit: "g_dl",
    baseValue: 14.6,
    low: 13.5,
    high: 17.5,
  },
  {
    category: "hematology",
    displayName: "Hematology",
    canonicalName: "hematocrit",
    rawName: "Hematocrito",
    rawUnit: "%",
    baseUnit: "percent",
    baseValue: 43.2,
    low: 39.0,
    high: 50.0,
  },
  {
    category: "hematology",
    displayName: "Hematology",
    canonicalName: "platelets",
    rawName: "Plaquetas",
    rawUnit: "/mm3",
    baseUnit: "per_mm3",
    baseValue: 245000,
    low: 150000,
    high: 450000,
  },
  {
    category: "renal_function",
    displayName: "Renal Function",
    canonicalName: "creatinine",
    rawName: "Creatinina",
    rawUnit: "mg/dL",
    baseUnit: "mg_dl",
    baseValue: 0.92,
    low: 0.7,
    high: 1.3,
  },
  {
    category: "renal_function",
    displayName: "Renal Function",
    canonicalName: "urea",
    rawName: "Ureia",
    rawUnit: "mg/dL",
    baseUnit: "mg_dl",
    baseValue: 31,
    low: 15,
    high: 45,
  },
  {
    category: "renal_function",
    displayName: "Renal Function",
    canonicalName: "egfr",
    rawName: "TFG Estimada",
    rawUnit: "mL/min",
    baseUnit: "ml_min",
    baseValue: 98,
    low: 60,
    high: 120,
  },
];

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/**
 * Signs an HS256 JWT identical to `jsonwebtoken.sign({}, secret, { subject, expiresIn })`.
 */
export function signAccessToken(userId: string, secret: string, ttlSeconds = 3600): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iat: nowSec,
      exp: nowSec + ttlSeconds,
      sub: userId,
    }),
  );
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return `${header}.${payload}.${signature}`;
}

/**
 * Produces a standard PHC Argon2id hash matching node-argon2 defaults (64 MiB, t=3)
 * so `apps/api`'s `argon2.verify(...)` runs authentic production-cost verification.
 */
async function hashArgon2id(plain: string): Promise<string> {
  return Bun.password.hash(plain, {
    algorithm: "argon2id",
    memoryCost: 65536,
    timeCost: 3,
  });
}

async function ensureObservationDefinitions(db: Database): Promise<Map<string, string>> {
  const defMap = new Map<string, string>();
  const categoryIds = new Map<string, number>();

  for (const b of BIOMARKERS) {
    let catId = categoryIds.get(b.category);
    if (catId === undefined) {
      const catRes = await db.query<{ id: number }>(
        `INSERT INTO observation_categories (code, display_name)
         VALUES ($1, $2)
         ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
         RETURNING id`,
        [b.category, b.displayName],
      );
      catId = catRes.rows[0].id;
      categoryIds.set(b.category, catId);
    }

    const defRes = await db.query<{ id: string }>(
      `INSERT INTO observation_definitions (category_id, canonical_name, base_unit)
       VALUES ($1, $2, $3)
       ON CONFLICT (canonical_name) DO UPDATE SET base_unit = EXCLUDED.base_unit
       RETURNING id`,
      [catId, b.canonicalName, b.baseUnit],
    );
    defMap.set(b.canonicalName, defRes.rows[0].id);
  }

  return defMap;
}

export interface SeedOptions {
  db: Database;
  jwtSecret: string;
  runId: string;
  manifestPath: string;
  authUserCount?: number;
  readUserCount?: number;
  reportsPerReadUser?: number;
  uploadUserCount?: number;
}

export async function seedLoadTestData(opts: SeedOptions): Promise<SeedManifest> {
  const {
    db,
    jwtSecret,
    runId,
    manifestPath,
    authUserCount = 18,
    readUserCount = 5,
    reportsPerReadUser = 10,
    uploadUserCount = 4,
  } = opts;

  const password = "LoadTestPassword123!";
  const sharedPasswordHash = await hashArgon2id(password);
  const defMap = await ensureObservationDefinitions(db);

  const authUsers: SeededAuthUser[] = [];
  const readUsers: SeededReadUser[] = [];
  const uploadUsers: SeededUploadUser[] = [];
  const allUserIds: string[] = [];

  // 1. Seed active Auth users + valid sessions for login & refresh load scenarios
  for (let i = 0; i < authUserCount; i++) {
    const email = `loadtest_${runId}_auth_${i}@binderlex.com`;
    const userRes = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, is_active)
       VALUES ($1, $2, true)
       RETURNING id`,
      [email, sharedPasswordHash],
    );
    const userId = userRes.rows[0].id;
    allUserIds.push(userId);

    const refreshSecret = crypto.randomBytes(32).toString("hex");
    const refreshHash = await hashArgon2id(refreshSecret);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const sessRes = await db.query<{ id: string }>(
      `INSERT INTO sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [userId, refreshHash, expiresAt],
    );

    authUsers.push({
      id: userId,
      email,
      password,
      refreshCookie: `refreshToken=${sessRes.rows[0].id}.${refreshSecret}`,
    });
  }

  // 2. Seed Read-heavy users with realistic multi-report, multi-category clinical history
  for (let u = 0; u < readUserCount; u++) {
    const email = `loadtest_${runId}_read_${u}@binderlex.com`;
    const userRes = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, is_active)
       VALUES ($1, $2, true)
       RETURNING id`,
      [email, sharedPasswordHash],
    );
    const userId = userRes.rows[0].id;
    allUserIds.push(userId);

    const reportIds: string[] = [];
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      for (let r = 0; r < reportsPerReadUser; r++) {
        const fileId = crypto.randomUUID();
        const collectionDate = new Date(Date.UTC(2026, 0, 1 + r * 28)).toISOString().split("T")[0];

        await client.query(
          `INSERT INTO files (id, user_id, original_filename, object_key, size_bytes, status, enqueued_at, processed_at)
           VALUES ($1, $2, $3, $4, $5, 'SUCCEEDED', now() - interval '1 hour', now() - interval '59 minutes')`,
          [fileId, userId, `lab_report_${r + 1}.pdf`, `${userId}/${fileId}.pdf`, 102400],
        );

        const repRes = await client.query<{ id: string }>(
          `INSERT INTO reports (file_id, collection_date, lab_name)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [fileId, collectionDate, `Binderlex Lab #${(r % 3) + 1}`],
        );
        const reportId = repRes.rows[0].id;
        reportIds.push(reportId);

        for (const b of BIOMARKERS) {
          const defId = defMap.get(b.canonicalName);
          if (!defId) continue;
          const jitter = ((r - reportsPerReadUser / 2) * 0.02 + u * 0.01) * b.baseValue;
          const value = Math.round((b.baseValue + jitter) * 100) / 100;
          await client.query(
            `INSERT INTO observations (
               report_id, observation_id, raw_name, raw_value, raw_unit,
               normalized_value, reference_low, reference_high
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [reportId, defId, b.rawName, String(value), b.rawUnit, value, b.low, b.high],
          );
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    readUsers.push({
      id: userId,
      email,
      accessToken: signAccessToken(userId, jwtSecret, 3600),
      reportIds,
    });
  }

  // 3. Seed Upload-burst users
  for (let i = 0; i < uploadUserCount; i++) {
    const email = `loadtest_${runId}_upload_${i}@binderlex.com`;
    const userRes = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, is_active)
       VALUES ($1, $2, true)
       RETURNING id`,
      [email, sharedPasswordHash],
    );
    const userId = userRes.rows[0].id;
    allUserIds.push(userId);

    uploadUsers.push({
      id: userId,
      email,
      accessToken: signAccessToken(userId, jwtSecret, 3600),
    });
  }

  const manifest: SeedManifest = {
    runId,
    authUsers,
    readUsers,
    uploadUsers,
    categories: ["lipid_panel", "glucose_metabolism", "renal_function"],
    allUserIds,
  };

  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

export async function cleanupSeedData(
  db: Database,
  storage: StorageClient,
  bucket: string,
  runId: string,
): Promise<{ deletedUsers: number; deletedObjects: number }> {
  const emailPattern = `loadtest_${runId}_%`;
  const userRows = await db.query<{ id: string }>("SELECT id FROM users WHERE email LIKE $1", [
    emailPattern,
  ]);

  let deletedObjects = 0;
  for (const row of userRows.rows) {
    try {
      const keys = await storage.listFiles(bucket, `${row.id}/`);
      for (const key of keys) {
        await storage.deleteFile(bucket, key);
        deletedObjects++;
      }
    } catch {
      // Best-effort MinIO cleanup for non-existent prefixes
    }
  }

  const delRes = await db.query("DELETE FROM users WHERE email LIKE $1", [emailPattern]);
  return {
    deletedUsers: delRes.rowCount ?? 0,
    deletedObjects,
  };
}
