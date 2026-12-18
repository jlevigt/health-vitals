import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import crypto from "node:crypto";
import type { Database, Logger } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { hashOpaqueToken } from "../token-hash.ts";
import { RefreshTokenService } from "./service.ts";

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

const VALID_SESSION_ID = "11111111-2222-3333-4444-555555555555";
const USER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("RefreshTokenService", () => {
  const originalJwtKey = process.env.SECRET_JWT_KEY;

  beforeEach(() => {
    process.env.SECRET_JWT_KEY = "test-jwt-secret-key-for-refresh-tests";
  });

  afterEach(() => {
    if (originalJwtKey === undefined) {
      delete process.env.SECRET_JWT_KEY;
    } else {
      process.env.SECRET_JWT_KEY = originalJwtKey;
    }
  });

  it("rejects malformed token format and invalid UUID before touching the database", async () => {
    const db = {
      query: mock(async () => ({ rows: [], rowCount: 0 })),
      connect: mock(async () => {
        throw new Error("should not open transaction");
      }),
    } as unknown as Database;

    const service = new RefreshTokenService(db, createLoggerMock());

    for (const badToken of [
      "no-dot-separator",
      `${VALID_SESSION_ID}.`,
      ".missing-session-id",
      "not-a-uuid.secret",
      `${VALID_SESSION_ID}.secret.extra`,
    ]) {
      await expect(service.execute({ refreshToken: badToken })).rejects.toMatchObject({
        message: "Invalid token format",
        statusCode: 400,
      });
    }

    expect(db.query).not.toHaveBeenCalled();
    expect(db.connect).not.toHaveBeenCalled();
  });

  it("rotates SHA-256 refresh token via atomic CAS update without opening a transaction", async () => {
    const currentSecret = crypto.randomBytes(32).toString("hex");
    const currentHash = hashOpaqueToken(currentSecret);
    let updatedParams: unknown[] | undefined;

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        if (sql.includes("FROM sessions s")) {
          return {
            rows: [
              {
                id: VALID_SESSION_ID,
                user_id: USER_ID,
                email: "user@example.com",
                token_hash: currentHash,
                expires_at: new Date(Date.now() + 60_000),
                revoked_at: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SET token_hash = $1, expires_at = $2")) {
          updatedParams = values;
          return { rows: [{ id: VALID_SESSION_ID }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      connect: mock(async () => {
        throw new Error("should not acquire pooled transaction client");
      }),
    } as unknown as Database;

    const service = new RefreshTokenService(db, createLoggerMock());
    const result = await service.execute({
      refreshToken: `${VALID_SESSION_ID}.${currentSecret}`,
    });

    expect(db.connect).not.toHaveBeenCalled();
    expect(result.refreshToken.startsWith(`${VALID_SESSION_ID}.`)).toBe(true);

    const [, newSecret] = result.refreshToken.split(".");
    expect(newSecret).toBeDefined();
    expect(newSecret).not.toBe(currentSecret);

    expect(updatedParams?.[0]).toBe(hashOpaqueToken(newSecret ?? ""));
    expect(updatedParams?.[2]).toBe(VALID_SESSION_ID);
    expect(updatedParams?.[3]).toBe(currentHash);

    const decoded = jwt.verify(result.accessToken, process.env.SECRET_JWT_KEY ?? "") as {
      sub: string;
    };
    expect(decoded.sub).toBe(USER_ID);
  });

  it("upgrades legacy $argon2id$ session token to SHA-256 on refresh", async () => {
    const currentSecret = crypto.randomBytes(32).toString("hex");
    const legacyHash = await argon2.hash(currentSecret);
    let updatedParams: unknown[] | undefined;

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        if (sql.includes("FROM sessions s")) {
          return {
            rows: [
              {
                id: VALID_SESSION_ID,
                user_id: USER_ID,
                email: "legacy@example.com",
                token_hash: legacyHash,
                expires_at: new Date(Date.now() + 60_000),
                revoked_at: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SET token_hash = $1, expires_at = $2")) {
          updatedParams = values;
          return { rows: [{ id: VALID_SESSION_ID }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      connect: mock(async () => {
        throw new Error("should not acquire pooled transaction client");
      }),
    } as unknown as Database;

    const service = new RefreshTokenService(db, createLoggerMock());
    const result = await service.execute({
      refreshToken: `${VALID_SESSION_ID}.${currentSecret}`,
    });

    const [, newSecret] = result.refreshToken.split(".");
    expect(String(updatedParams?.[0])).toMatch(/^[0-9a-f]{64}$/);
    expect(updatedParams?.[0]).toBe(hashOpaqueToken(newSecret ?? ""));
    expect(updatedParams?.[3]).toBe(legacyHash);
  });

  it("persists session revocation outside any transaction when token verification fails (suspected theft)", async () => {
    const validSecret = crypto.randomBytes(32).toString("hex");
    const storedHash = hashOpaqueToken(validSecret);
    const executedQueries: Array<{ sql: string; values?: unknown[] }> = [];

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        executedQueries.push({ sql: sql.trim(), values });
        if (sql.includes("FROM sessions s")) {
          return {
            rows: [
              {
                id: VALID_SESSION_ID,
                user_id: USER_ID,
                email: "user@example.com",
                token_hash: storedHash,
                expires_at: new Date(Date.now() + 60_000),
                revoked_at: null,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      }),
      connect: mock(async () => {
        throw new Error("revocation must not run inside a rolled-back transaction");
      }),
    } as unknown as Database;

    const logger = createLoggerMock();
    const service = new RefreshTokenService(db, logger);

    await expect(
      service.execute({ refreshToken: `${VALID_SESSION_ID}.stolen-wrong-secret` }),
    ).rejects.toMatchObject({
      message: "Invalid token",
      statusCode: 401,
    });

    expect(db.connect).not.toHaveBeenCalled();
    expect(executedQueries).toContainEqual({
      sql: "UPDATE sessions SET revoked_at = NOW() WHERE id = $1",
      values: [VALID_SESSION_ID],
    });
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("revokes session and rejects with 401 when CAS update returns rowCount === 0 (concurrent replay)", async () => {
    const currentSecret = crypto.randomBytes(32).toString("hex");
    const storedHash = hashOpaqueToken(currentSecret);
    const executedQueries: Array<{ sql: string; values?: unknown[] }> = [];

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        executedQueries.push({ sql: sql.trim(), values });
        if (sql.includes("FROM sessions s")) {
          return {
            rows: [
              {
                id: VALID_SESSION_ID,
                user_id: USER_ID,
                email: "user@example.com",
                token_hash: storedHash,
                expires_at: new Date(Date.now() + 60_000),
                revoked_at: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SET token_hash = $1, expires_at = $2")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 1 };
      }),
      connect: mock(async () => {
        throw new Error("should not acquire pooled transaction client");
      }),
    } as unknown as Database;

    const logger = createLoggerMock();
    const service = new RefreshTokenService(db, logger);

    await expect(
      service.execute({ refreshToken: `${VALID_SESSION_ID}.${currentSecret}` }),
    ).rejects.toBeInstanceOf(AppError);

    expect(executedQueries).toContainEqual({
      sql: "UPDATE sessions SET revoked_at = NOW() WHERE id = $1",
      values: [VALID_SESSION_ID],
    });
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("rejects missing or expired sessions with 401", async () => {
    const expiredDb = {
      query: mock(async () => ({
        rows: [
          {
            id: VALID_SESSION_ID,
            user_id: USER_ID,
            email: "user@example.com",
            token_hash: hashOpaqueToken("secret"),
            expires_at: new Date(Date.now() - 60_000),
            revoked_at: null,
          },
        ],
        rowCount: 1,
      })),
    } as unknown as Database;

    const expiredService = new RefreshTokenService(expiredDb, createLoggerMock());
    await expect(
      expiredService.execute({ refreshToken: `${VALID_SESSION_ID}.secret` }),
    ).rejects.toMatchObject({
      message: "Session expired",
      statusCode: 401,
    });

    const missingDb = {
      query: mock(async () => ({ rows: [], rowCount: 0 })),
    } as unknown as Database;
    const missingService = new RefreshTokenService(missingDb, createLoggerMock());
    await expect(
      missingService.execute({ refreshToken: `${VALID_SESSION_ID}.secret` }),
    ).rejects.toMatchObject({
      message: "Invalid or expired session",
      statusCode: 401,
    });
  });
});
