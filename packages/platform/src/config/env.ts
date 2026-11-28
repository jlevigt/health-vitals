import {
  DEFAULT_EXAM_EXTRACTION_MODEL,
  ExamExtractionModelSchema,
  LLMProviderType,
  LLMProviderTypeSchema,
} from "@health-vitals/contracts";
import { z } from "zod";

/**
 * Unified Environment Schema
 *
 * This schema contains all environment variables used across the monorepo.
 * Apps fail fast if required core variables are missing.
 * App-specific variables are optional at the schema level to allow for lean deployments,
 * but individual apps should verify their specific needs at startup.
 */
const envSchema = z.object({
  // --- Core / Common ---
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_VERSION: z.string().min(1).optional().default("dev"),
  FLY_REGION: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1).describe("PostgreSQL connection string"),

  // --- Storage ---
  STORAGE_ENDPOINT: z.string().min(1),
  STORAGE_REGION: z.string().min(1),
  STORAGE_ACCESS_KEY: z.string().min(1),
  STORAGE_SECRET_KEY: z.string().min(1),
  STORAGE_BUCKET: z.string().min(1).optional().default("lab-reports"),

  // --- Queue ---
  RABBITMQ_URL: z.string().min(1).describe("RabbitMQ connection string"),

  // --- API Specific ---
  PORT: z.coerce.number().optional().default(3000),
  WEB_URL: z.string().optional(),
  SECRET_JWT_KEY: z.string().optional(),

  // --- Mail ---
  MAIL_HOST: z.string().optional(),
  MAIL_PORT: z.coerce.number().optional(),
  MAIL_USER: z.string().optional(),
  MAIL_PASS: z.string().optional(),
  MAIL_PROVIDER: z.string().optional(),
  MAIL_FROM: z.string().optional().default("HealthVitals <noreply@binderlex.com>"),
  RESEND_API_KEY: z.string().optional(),

  // --- Worker / AI Specific ---
  LLM_PROVIDER: LLMProviderTypeSchema.optional().default(LLMProviderType.GOOGLE),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: ExamExtractionModelSchema.optional().default(DEFAULT_EXAM_EXTRACTION_MODEL),
  OLLAMA_BASE_URL: z.string().url().optional().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().optional().default("llama3.2"),
});

/**
 * Migrator-Scoped Environment Schema
 *
 * Allows one-shot SQL migrations to run with least-privilege credentials:
 * only DATABASE_URL is required unless MIGRATOR_INIT_STORAGE is explicitly enabled
 * (or NODE_ENV=development for local Docker Compose MinIO bootstrapping).
 */
const migratorBaseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.string().min(1).describe("Direct PostgreSQL connection string"),
  MIGRATIONS_DIR: z.string().min(1).optional(),
  MIGRATOR_INIT_STORAGE: z.enum(["true", "false"]).optional(),
  STORAGE_ENDPOINT: z.string().min(1).optional(),
  STORAGE_REGION: z.string().min(1).optional(),
  STORAGE_ACCESS_KEY: z.string().min(1).optional(),
  STORAGE_SECRET_KEY: z.string().min(1).optional(),
  STORAGE_BUCKET: z.string().min(1).optional().default("lab-reports"),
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
      "STORAGE_ENDPOINT",
      "STORAGE_REGION",
      "STORAGE_ACCESS_KEY",
      "STORAGE_SECRET_KEY",
    ] as const;

    for (const key of storageKeys) {
      if (!data[key]) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Required when MIGRATOR_INIT_STORAGE is enabled`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;
export type MigratorEnv = z.infer<typeof migratorEnvSchema>;

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `  - ${path}: ${issue.message}`;
    })
    .join("\n");
}

/**
 * Parse and validate full application environment variables.
 * Never logs raw secret values on failure.
 */
export function parseAppEnv(rawEnv: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    process.stderr.write(`Invalid environment configuration:\n${formatZodIssues(parsed.error)}\n`);
    throw new Error("Invalid environment configuration");
  }

  return parsed.data;
}

/**
 * Parse and validate migrator-scoped environment variables.
 * Never logs raw secret values on failure.
 */
export function parseMigratorEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): MigratorEnv {
  const parsed = migratorEnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    process.stderr.write(
      `Invalid migrator environment configuration:\n${formatZodIssues(parsed.error)}\n`,
    );
    throw new Error("Invalid migrator environment configuration");
  }

  return parsed.data;
}

let cachedEnv: Env | null = null;

function getEnv(): Env {
  if (!cachedEnv) {
    try {
      cachedEnv = parseAppEnv(process.env);
    } catch {
      process.exit(1);
    }
  }
  return cachedEnv;
}

/**
 * Lazily validated singleton environment for long-running apps (API & Worker).
 * Laziness allows single-purpose tools like the migrator to import `parseMigratorEnv`
 * from this module without triggering full app env validation.
 */
export const env: Env = new Proxy({} as Env, {
  get(_target, prop: string | symbol) {
    const resolved = getEnv();
    return Reflect.get(resolved, prop);
  },
  ownKeys() {
    return Reflect.ownKeys(getEnv());
  },
  getOwnPropertyDescriptor(_target, prop: string | symbol) {
    return Reflect.getOwnPropertyDescriptor(getEnv(), prop);
  },
});
