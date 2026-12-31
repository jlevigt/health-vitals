import {
  DEFAULT_EXAM_EXTRACTION_MODEL,
  ExamExtractionModelSchema,
  LLMProviderType,
  LLMProviderTypeSchema,
} from "@health-vitals/contracts";
import { z } from "zod";

/**
 * Shared runtime environment variables required by both long-running services
 * (`apps/api` and `apps/worker`). Keys are kept in alphabetical order.
 */
const baseRuntimeEnvFields = {
  APP_VERSION: z.string().min(1).optional().default("dev"),
  DATABASE_URL: z.string().min(1).describe("PostgreSQL connection string"),
  FLY_REGION: z.string().min(1).optional(),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  RABBITMQ_URL: z.string().min(1).describe("RabbitMQ connection string"),
  STORAGE_ACCESS_KEY: z.string().min(1),
  STORAGE_BUCKET: z.string().min(1).optional().default("lab-reports"),
  STORAGE_ENDPOINT: z.string().min(1),
  STORAGE_REGION: z.string().min(1),
  STORAGE_SECRET_KEY: z.string().min(1),
} as const;

/**
 * API-only environment variables (`apps/api`).
 * Deliberately excludes LLM provider keys (`GEMINI_API_KEY`, `OLLAMA_*`).
 */
const apiOnlyEnvFields = {
  AUTH_RATE_LIMIT_ENABLED: z.enum(["true", "false"]).optional(),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().optional().default(20),
  AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS: z.coerce.number().int().positive().optional().default(60),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().optional().default(60_000),
  MAIL_FROM: z.string().optional().default("HealthVitals <noreply@binderlex.com>"),
  MAIL_HOST: z.string().optional(),
  MAIL_PASS: z.string().optional(),
  MAIL_PORT: z.coerce.number().optional(),
  MAIL_PROVIDER: z.enum(["resend", "nodemailer", "mock"]).optional(),
  MAIL_USER: z.string().optional(),
  MAX_USER_STORAGE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .default(100 * 1024 * 1024),
  PORT: z.coerce.number().optional().default(3000),
  RESEND_API_KEY: z.string().optional(),
  SECRET_JWT_KEY: z.string().min(1),
  WEB_URL: z.string().optional(),
} as const;

/**
 * Worker-only environment variables (`apps/worker`).
 * Deliberately excludes auth and mail secrets (`SECRET_JWT_KEY`, `RESEND_API_KEY`, `MAIL_*`).
 */
const workerOnlyEnvFields = {
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: ExamExtractionModelSchema.optional().default(DEFAULT_EXAM_EXTRACTION_MODEL),
  LLM_PROVIDER: LLMProviderTypeSchema.optional().default(LLMProviderType.GOOGLE),
  OLLAMA_BASE_URL: z.string().url().optional().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().optional().default("llama3.2"),
} as const;

const apiEnvSchema = z
  .object({
    ...baseRuntimeEnvFields,
    ...apiOnlyEnvFields,
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== "test" && data.MAIL_PROVIDER === "resend" && !data.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "Required when MAIL_PROVIDER is 'resend'",
      });
    }
    if (data.NODE_ENV === "production" && data.MAIL_PROVIDER === "mock") {
      ctx.addIssue({
        code: "custom",
        path: ["MAIL_PROVIDER"],
        message: "MAIL_PROVIDER='mock' is not allowed when NODE_ENV is 'production'",
      });
    }
  });

const workerEnvSchema = z
  .object({
    ...baseRuntimeEnvFields,
    ...workerOnlyEnvFields,
  })
  .superRefine((data, ctx) => {
    if (
      data.NODE_ENV !== "test" &&
      data.LLM_PROVIDER === LLMProviderType.GOOGLE &&
      !data.GEMINI_API_KEY
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["GEMINI_API_KEY"],
        message: "Required when LLM_PROVIDER is 'google'",
      });
    }
  });

/**
 * Unified Environment Schema (legacy superset kept for backwards compatibility).
 * Prefer `parseApiEnv` / `apiEnv`, `parseWorkerEnv` / `workerEnv`, or `parseMigratorEnv`.
 */
const envSchema = z.object({
  ...baseRuntimeEnvFields,
  ...apiOnlyEnvFields,
  ...workerOnlyEnvFields,
  SECRET_JWT_KEY: z.string().optional(),
});

/**
 * Migrator-Scoped Environment Schema
 *
 * Allows one-shot SQL migrations to run with least-privilege credentials:
 * only DATABASE_URL is required unless MIGRATOR_INIT_STORAGE is explicitly enabled
 * (or NODE_ENV=development for local Docker Compose MinIO bootstrapping).
 */
const migratorBaseEnvSchema = z.object({
  DATABASE_URL: z.string().min(1).describe("Direct PostgreSQL connection string"),
  MIGRATIONS_DIR: z.string().min(1).optional(),
  MIGRATOR_INIT_STORAGE: z.enum(["true", "false"]).optional(),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  STORAGE_ACCESS_KEY: z.string().min(1).optional(),
  STORAGE_BUCKET: z.string().min(1).optional().default("lab-reports"),
  STORAGE_ENDPOINT: z.string().min(1).optional(),
  STORAGE_REGION: z.string().min(1).optional(),
  STORAGE_SECRET_KEY: z.string().min(1).optional(),
});

const migratorEnvSchema = migratorBaseEnvSchema
  .transform((data) => {
    const shouldInitStorage =
      data.MIGRATOR_INIT_STORAGE !== undefined
        ? data.MIGRATOR_INIT_STORAGE === "true"
        : data.NODE_ENV === "development";

    return {
      ...data,
      MIGRATOR_INIT_STORAGE: shouldInitStorage,
    };
  })
  .superRefine((data, ctx) => {
    if (!data.MIGRATOR_INIT_STORAGE) {
      return;
    }

    const storageKeys = [
      "STORAGE_ACCESS_KEY",
      "STORAGE_ENDPOINT",
      "STORAGE_REGION",
      "STORAGE_SECRET_KEY",
    ] as const;

    for (const key of storageKeys) {
      if (!data[key]) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "Required when MIGRATOR_INIT_STORAGE is enabled",
        });
      }
    }
  });

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;
export type MigratorEnv = z.infer<typeof migratorEnvSchema>;
export type Env = z.infer<typeof envSchema>;

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `  - ${path}: ${issue.message}`;
    })
    .join("\n");
}

function parseWithSchema<T>(
  schema: z.ZodType<T>,
  label: string,
  rawEnv: Record<string, string | undefined>,
): T {
  const parsed = schema.safeParse(rawEnv);

  if (!parsed.success) {
    process.stderr.write(`Invalid ${label}:\n${formatZodIssues(parsed.error)}\n`);
    throw new Error(`Invalid ${label}`);
  }

  return parsed.data;
}

/**
 * Parse and validate API-scoped environment variables (`apps/api`).
 * Never logs raw secret values on failure.
 */
export function parseApiEnv(rawEnv: Record<string, string | undefined> = process.env): ApiEnv {
  return parseWithSchema(apiEnvSchema, "API environment configuration", rawEnv);
}

/**
 * Parse and validate Worker-scoped environment variables (`apps/worker`).
 * Never logs raw secret values on failure.
 */
export function parseWorkerEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): WorkerEnv {
  return parseWithSchema(workerEnvSchema, "worker environment configuration", rawEnv);
}

/**
 * Parse and validate migrator-scoped environment variables (`apps/jobs/migrator`).
 * Never logs raw secret values on failure.
 */
export function parseMigratorEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): MigratorEnv {
  return parseWithSchema(migratorEnvSchema, "migrator environment configuration", rawEnv);
}

/**
 * Parse and validate full application environment variables (legacy superset).
 * Never logs raw secret values on failure.
 */
export function parseAppEnv(rawEnv: Record<string, string | undefined> = process.env): Env {
  return parseWithSchema(envSchema, "environment configuration", rawEnv);
}

function createLazyEnvProxy<T extends object>(parse: () => T): T {
  let cached: T | null = null;

  const resolve = (): T => {
    if (!cached) {
      try {
        cached = parse();
      } catch {
        process.exit(1);
      }
    }
    return cached;
  };

  return new Proxy({} as T, {
    get(_target, prop: string | symbol) {
      return Reflect.get(resolve(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(resolve());
    },
    getOwnPropertyDescriptor(_target, prop: string | symbol) {
      return Reflect.getOwnPropertyDescriptor(resolve(), prop);
    },
  });
}

/**
 * Lazily validated API-scoped environment singleton (`apps/api`).
 */
export const apiEnv: ApiEnv = createLazyEnvProxy(() => parseApiEnv(process.env));

/**
 * Lazily validated Worker-scoped environment singleton (`apps/worker`).
 */
export const workerEnv: WorkerEnv = createLazyEnvProxy(() => parseWorkerEnv(process.env));

/**
 * Lazily validated legacy superset environment singleton.
 * Prefer `apiEnv` in `apps/api`, `workerEnv` in `apps/worker`, and `parseMigratorEnv` in `apps/jobs/migrator`.
 */
export const env: Env = createLazyEnvProxy(() => parseAppEnv(process.env));

/**
 * Scoped runtime environment accessors so feature services, controllers, and
 * platform adapters never read `process.env` directly while remaining safe in
 * isolated unit tests where full service schemas are not initialized.
 */
export function isProductionEnv(rawEnv: Record<string, string | undefined> = process.env): boolean {
  return rawEnv.NODE_ENV === "production";
}

export function getLogLevelEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): string | undefined {
  return rawEnv.LOG_LEVEL;
}

export function getJwtSecretEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): string | undefined {
  return rawEnv.SECRET_JWT_KEY;
}

export function getWebUrlEnv(
  fallback = "http://localhost:5173",
  rawEnv: Record<string, string | undefined> = process.env,
): string {
  return rawEnv.WEB_URL || fallback;
}

export function getGeminiApiKeyEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): string | undefined {
  return rawEnv.GEMINI_API_KEY;
}
