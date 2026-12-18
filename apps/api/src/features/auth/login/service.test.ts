import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Database, Logger } from "@health-vitals/platform";
import argon2 from "argon2";
import { hashOpaqueToken } from "../token-hash.ts";
import { AuthenticateUserService } from "./service.ts";

function createLoggerMock(): Logger {
  const logger: Logger = {
    info: mock(() => {}),
    warn: mock(() => {}),
    error: mock(() => {}),
    debug: mock(() => {}),
    child: mock(() => logger),
  };
  return logger;
}

describe("AuthenticateUserService", () => {
  const originalJwtKey = process.env.SECRET_JWT_KEY;

  beforeEach(() => {
    process.env.SECRET_JWT_KEY = "test-jwt-secret-key-for-login-tests";
  });

  afterEach(() => {
    if (originalJwtKey === undefined) {
      delete process.env.SECRET_JWT_KEY;
    } else {
      process.env.SECRET_JWT_KEY = originalJwtKey;
    }
  });

  it("verifies password with Argon2id and stores refresh token hash as SHA-256", async () => {
    const passwordHash = await argon2.hash("correct-password");
    let insertedTokenHash = "";

    let lookupSql = "";

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        if (sql.includes("FROM users WHERE LOWER(email) = LOWER($1)")) {
          lookupSql = sql;
          return {
            rows: [
              {
                id: "user-1",
                email: "user@example.com",
                password_hash: passwordHash,
                is_active: true,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("INSERT INTO sessions")) {
          insertedTokenHash = String(values?.[1] ?? "");
          return { rows: [{ id: "session-uuid-1" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
    } as unknown as Database;

    const service = new AuthenticateUserService(db, createLoggerMock());
    const result = await service.execute({
      email: "User@Example.COM",
      password: "correct-password",
    });

    expect(lookupSql).toContain("WHERE LOWER(email) = LOWER($1)");
    expect(result.user).toEqual({ id: "user-1", email: "user@example.com" });
    expect(result.accessToken).toBeTruthy();

    const [sessionId, secret] = result.refreshToken.split(".");
    expect(sessionId).toBe("session-uuid-1");
    expect(secret).toBeDefined();
    expect(insertedTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(insertedTokenHash).toBe(hashOpaqueToken(secret ?? ""));
  });

  it("rejects wrong password with 401", async () => {
    const passwordHash = await argon2.hash("correct-password");
    const db = {
      query: mock(async () => ({
        rows: [
          {
            id: "user-1",
            email: "user@example.com",
            password_hash: passwordHash,
            is_active: true,
          },
        ],
        rowCount: 1,
      })),
    } as unknown as Database;

    const service = new AuthenticateUserService(db, createLoggerMock());
    await expect(
      service.execute({ email: "user@example.com", password: "wrong-password" }),
    ).rejects.toMatchObject({
      message: "Invalid credentials",
      statusCode: 401,
    });
  });
});
