import { describe, expect, it, spyOn } from "bun:test";
import { parseApiEnv, parseAppEnv, parseMigratorEnv, parseWorkerEnv } from "./env.ts";

describe("Environment configuration parsing", () => {
  describe("parseApiEnv", () => {
    const baseApiRaw = {
      DATABASE_URL: "postgres://user:pass@localhost:5432/dev",
      RABBITMQ_URL: "amqp://localhost:5672",
      SECRET_JWT_KEY: "super-secret-jwt-key",
      STORAGE_ACCESS_KEY: "access",
      STORAGE_ENDPOINT: "http://localhost:9000",
      STORAGE_REGION: "us-east-1",
      STORAGE_SECRET_KEY: "secret",
    };

    it("parses API-only environment and strips worker secrets", () => {
      const parsed = parseApiEnv({
        ...baseApiRaw,
        GEMINI_API_KEY: "should-not-leak-into-api-env",
      });

      expect(parsed.SECRET_JWT_KEY).toBe("super-secret-jwt-key");
      expect(parsed.PORT).toBe(3000);
      expect(parsed.STORAGE_BUCKET).toBe("lab-reports");
      expect("GEMINI_API_KEY" in parsed).toBe(false);
    });

    it("fails fast when SECRET_JWT_KEY is missing or RESEND_API_KEY is missing for resend", () => {
      const spy = spyOn(process.stderr, "write").mockImplementation(() => true);
      try {
        expect(() =>
          parseApiEnv({
            DATABASE_URL: baseApiRaw.DATABASE_URL,
            RABBITMQ_URL: baseApiRaw.RABBITMQ_URL,
            STORAGE_ACCESS_KEY: baseApiRaw.STORAGE_ACCESS_KEY,
            STORAGE_ENDPOINT: baseApiRaw.STORAGE_ENDPOINT,
            STORAGE_REGION: baseApiRaw.STORAGE_REGION,
            STORAGE_SECRET_KEY: baseApiRaw.STORAGE_SECRET_KEY,
          }),
        ).toThrow("Invalid API environment configuration");

        expect(() =>
          parseApiEnv({
            ...baseApiRaw,
            MAIL_PROVIDER: "resend",
            NODE_ENV: "production",
          }),
        ).toThrow("Invalid API environment configuration");

        expect(() =>
          parseApiEnv({
            ...baseApiRaw,
            MAIL_PROVIDER: "mock",
            NODE_ENV: "production",
          }),
        ).toThrow("Invalid API environment configuration");
      } finally {
        spy.mockRestore();
      }
    });

    it("accepts MAIL_PROVIDER='mock' in development and test environments", () => {
      const devParsed = parseApiEnv({
        ...baseApiRaw,
        MAIL_PROVIDER: "mock",
        NODE_ENV: "development",
      });
      const testParsed = parseApiEnv({
        ...baseApiRaw,
        MAIL_PROVIDER: "mock",
        NODE_ENV: "test",
      });

      expect(devParsed.MAIL_PROVIDER).toBe("mock");
      expect(testParsed.MAIL_PROVIDER).toBe("mock");
    });

    it("provides defaults for auth rate limiting and per-user storage quota", () => {
      const parsed = parseApiEnv(baseApiRaw);

      expect(parsed.AUTH_RATE_LIMIT_ENABLED).toBeUndefined();
      expect(parsed.AUTH_RATE_LIMIT_MAX_REQUESTS).toBe(20);
      expect(parsed.AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS).toBe(60);
      expect(parsed.AUTH_RATE_LIMIT_WINDOW_MS).toBe(60_000);
      expect(parsed.MAX_USER_STORAGE_BYTES).toBe(100 * 1024 * 1024);
    });

    it("accepts valid overrides for auth rate limiting and per-user storage quota", () => {
      const parsed = parseApiEnv({
        ...baseApiRaw,
        AUTH_RATE_LIMIT_ENABLED: "true",
        AUTH_RATE_LIMIT_MAX_REQUESTS: "10",
        AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS: "30",
        AUTH_RATE_LIMIT_WINDOW_MS: "120000",
        MAX_USER_STORAGE_BYTES: "52428800",
      });

      expect(parsed.AUTH_RATE_LIMIT_ENABLED).toBe("true");
      expect(parsed.AUTH_RATE_LIMIT_MAX_REQUESTS).toBe(10);
      expect(parsed.AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS).toBe(30);
      expect(parsed.AUTH_RATE_LIMIT_WINDOW_MS).toBe(120_000);
      expect(parsed.MAX_USER_STORAGE_BYTES).toBe(52_428_800);
    });

    it("rejects non-positive or invalid values for rate limiting and storage quota fields", () => {
      const spy = spyOn(process.stderr, "write").mockImplementation(() => true);
      try {
        expect(() => parseApiEnv({ ...baseApiRaw, AUTH_RATE_LIMIT_MAX_REQUESTS: "0" })).toThrow(
          "Invalid API environment configuration",
        );

        expect(() => parseApiEnv({ ...baseApiRaw, AUTH_RATE_LIMIT_MAX_REQUESTS: "-5" })).toThrow(
          "Invalid API environment configuration",
        );

        expect(() =>
          parseApiEnv({ ...baseApiRaw, AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS: "0" }),
        ).toThrow("Invalid API environment configuration");

        expect(() => parseApiEnv({ ...baseApiRaw, AUTH_RATE_LIMIT_WINDOW_MS: "-1000" })).toThrow(
          "Invalid API environment configuration",
        );

        expect(() => parseApiEnv({ ...baseApiRaw, MAX_USER_STORAGE_BYTES: "0" })).toThrow(
          "Invalid API environment configuration",
        );

        expect(() => parseApiEnv({ ...baseApiRaw, MAX_USER_STORAGE_BYTES: "1.5" })).toThrow(
          "Invalid API environment configuration",
        );

        expect(() => parseApiEnv({ ...baseApiRaw, AUTH_RATE_LIMIT_ENABLED: "yes" })).toThrow(
          "Invalid API environment configuration",
        );
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe("parseWorkerEnv", () => {
    const baseWorkerRaw = {
      DATABASE_URL: "postgres://user:pass@localhost:5432/dev",
      LLM_PROVIDER: "mock",
      RABBITMQ_URL: "amqp://localhost:5672",
      STORAGE_ACCESS_KEY: "access",
      STORAGE_ENDPOINT: "http://localhost:9000",
      STORAGE_REGION: "us-east-1",
      STORAGE_SECRET_KEY: "secret",
    };

    it("parses Worker-only environment and strips API secrets", () => {
      const parsed = parseWorkerEnv({
        ...baseWorkerRaw,
        RESEND_API_KEY: "re_should_not_leak",
        SECRET_JWT_KEY: "jwt_should_not_leak",
      });

      expect(parsed.LLM_PROVIDER).toBe("mock");
      expect(parsed.STORAGE_BUCKET).toBe("lab-reports");
      expect("RESEND_API_KEY" in parsed).toBe(false);
      expect("SECRET_JWT_KEY" in parsed).toBe(false);
    });

    it("requires GEMINI_API_KEY when LLM_PROVIDER is google outside test mode", () => {
      const spy = spyOn(process.stderr, "write").mockImplementation(() => true);
      try {
        expect(() =>
          parseWorkerEnv({
            ...baseWorkerRaw,
            LLM_PROVIDER: "google",
            NODE_ENV: "production",
          }),
        ).toThrow("Invalid worker environment configuration");
      } finally {
        spy.mockRestore();
      }

      const validTest = parseWorkerEnv({
        ...baseWorkerRaw,
        LLM_PROVIDER: "google",
        NODE_ENV: "test",
      });
      expect(validTest.LLM_PROVIDER).toBe("google");
    });
  });

  describe("parseAppEnv", () => {
    it("parses valid app environment with defaults for APP_VERSION and STORAGE_BUCKET", () => {
      const parsed = parseAppEnv({
        DATABASE_URL: "postgres://user:pass@localhost:5432/dev",
        STORAGE_ENDPOINT: "http://localhost:9000",
        STORAGE_REGION: "us-east-1",
        STORAGE_ACCESS_KEY: "access",
        STORAGE_SECRET_KEY: "secret",
        RABBITMQ_URL: "amqp://localhost:5672",
      });

      expect(parsed.NODE_ENV).toBe("development");
      expect(parsed.APP_VERSION).toBe("dev");
      expect(parsed.STORAGE_BUCKET).toBe("lab-reports");
      expect(parsed.PORT).toBe(3000);
    });

    it("logs failing variable names to stderr without leaking secret values", () => {
      const stderrChunks: string[] = [];
      const spy = spyOn(process.stderr, "write").mockImplementation((chunk) => {
        stderrChunks.push(String(chunk));
        return true;
      });

      try {
        expect(() =>
          parseAppEnv({
            DATABASE_URL: "postgres://user:super_secret_password@localhost:5432/dev",
            SECRET_JWT_KEY: "top_secret_jwt_value",
          }),
        ).toThrow("Invalid environment configuration");

        const output = stderrChunks.join("");
        expect(output).toContain("STORAGE_ENDPOINT");
        expect(output).toContain("RABBITMQ_URL");
        expect(output).not.toContain("super_secret_password");
        expect(output).not.toContain("top_secret_jwt_value");
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe("parseMigratorEnv", () => {
    it("requires only DATABASE_URL in production when MIGRATOR_INIT_STORAGE is unset", () => {
      const parsed = parseMigratorEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://user:pass@ep-cool-123.us-east-1.aws.neon.tech/neondb",
      });

      expect(parsed.NODE_ENV).toBe("production");
      expect(parsed.MIGRATOR_INIT_STORAGE).toBe(false);
      expect(parsed.STORAGE_BUCKET).toBe("lab-reports");
    });

    it("defaults MIGRATOR_INIT_STORAGE to true in development and requires storage credentials", () => {
      const spy = spyOn(process.stderr, "write").mockImplementation(() => true);

      try {
        expect(() =>
          parseMigratorEnv({
            NODE_ENV: "development",
            DATABASE_URL: "postgres://user:pass@localhost:5432/dev",
          }),
        ).toThrow("Invalid migrator environment configuration");
      } finally {
        spy.mockRestore();
      }

      const validDev = parseMigratorEnv({
        NODE_ENV: "development",
        DATABASE_URL: "postgres://user:pass@localhost:5432/dev",
        STORAGE_ENDPOINT: "http://localhost:9000",
        STORAGE_REGION: "us-east-1",
        STORAGE_ACCESS_KEY: "minioadmin",
        STORAGE_SECRET_KEY: "minioadmin",
      });

      expect(validDev.MIGRATOR_INIT_STORAGE).toBe(true);
    });

    it("allows explicitly disabling storage init in development via MIGRATOR_INIT_STORAGE=false", () => {
      const parsed = parseMigratorEnv({
        NODE_ENV: "development",
        DATABASE_URL: "postgres://user:pass@localhost:5432/dev",
        MIGRATOR_INIT_STORAGE: "false",
      });

      expect(parsed.MIGRATOR_INIT_STORAGE).toBe(false);
    });
  });
});
