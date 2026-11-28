import { describe, expect, it, spyOn } from "bun:test";
import { parseAppEnv, parseMigratorEnv } from "./env.ts";

describe("Environment configuration parsing", () => {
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
