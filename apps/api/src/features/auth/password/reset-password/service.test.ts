import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import crypto from "node:crypto";
import type { Database, Logger } from "@health-vitals/platform";
import argon2 from "argon2";
import { hashOpaqueToken } from "../../token-hash.ts";
import { ResetPasswordService } from "./service.ts";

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

describe("ResetPasswordService", () => {
  afterEach(() => {
    mock.restore();
  });

  it("verifies token and hashes new password BEFORE BEGIN, then claims token, updates password, and revokes sessions", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashOpaqueToken(token);
    const events: string[] = [];
    let persistedPasswordHash = "";

    const origArgonHash = argon2.hash.bind(argon2);
    const wrappedHash = ((...args: Parameters<typeof argon2.hash>) => {
      events.push("ARGON2_HASH");
      return origArgonHash(...args);
    }) as typeof argon2.hash;
    spyOn(argon2, "hash").mockImplementation(wrappedHash);

    const handleClientQuery = async (sql: string, values?: unknown[]) => {
      const trimmed = sql.trim();
      if (trimmed === "BEGIN" || trimmed === "COMMIT") {
        events.push(trimmed);
        return { rows: [], rowCount: 0 };
      }
      if (trimmed.includes("UPDATE password_resets SET used_at = NOW()")) {
        events.push("CLAIM_TOKEN");
        return { rows: [{ id: "reset-1" }], rowCount: 1 };
      }
      if (trimmed.includes("UPDATE users SET password_hash = $1")) {
        events.push("UPDATE_PASSWORD");
        persistedPasswordHash = String(values?.[0] ?? "");
        return { rows: [], rowCount: 1 };
      }
      if (trimmed.includes("UPDATE sessions SET revoked_at = NOW()")) {
        events.push("REVOKE_SESSIONS");
        return { rows: [], rowCount: 2 };
      }
      return { rows: [], rowCount: 0 };
    };

    const client = {
      query: mock(handleClientQuery),
      release: mock(() => {
        events.push("RELEASE");
      }),
    };

    let lookupSql = "";
    const db = {
      query: mock(async (sql: string) => {
        lookupSql = sql;
        events.push("SELECT_RESET");
        return {
          rows: [
            {
              id: "reset-1",
              token_hash: tokenHash,
              expires_at: new Date(Date.now() + 60_000),
              user_id: "user-1",
            },
          ],
          rowCount: 1,
        };
      }),
      connect: mock(async () => client),
    } as unknown as Database;

    const service = new ResetPasswordService(db, createLoggerMock());
    await service.execute({
      email: "User@Example.COM",
      token,
      newPassword: "new-strong-password-123",
    });
    expect(lookupSql).toContain("WHERE LOWER(u.email) = LOWER($1)");

    expect(events).toEqual([
      "SELECT_RESET",
      "ARGON2_HASH",
      "BEGIN",
      "CLAIM_TOKEN",
      "UPDATE_PASSWORD",
      "REVOKE_SESSIONS",
      "COMMIT",
      "RELEASE",
    ]);
    expect(persistedPasswordHash.startsWith("$argon2")).toBe(true);
    expect(await argon2.verify(persistedPasswordHash, "new-strong-password-123")).toBe(true);
  });

  it("supports legacy $argon2id$ reset token verification", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const legacyHash = await argon2.hash(token);

    const client = {
      query: mock(async (sql: string) => {
        if (sql.includes("UPDATE password_resets")) {
          return { rows: [{ id: "reset-legacy" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async () => ({
        rows: [
          {
            id: "reset-legacy",
            token_hash: legacyHash,
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-legacy",
          },
        ],
        rowCount: 1,
      })),
      connect: mock(async () => client),
    } as unknown as Database;

    const service = new ResetPasswordService(db, createLoggerMock());
    await service.execute({
      email: "legacy@example.com",
      token,
      newPassword: "new-password-456",
    });

    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back and rejects with 400 when concurrent reset already claimed the token (rowCount === 0)", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const queries: string[] = [];

    const client = {
      query: mock(async (sql: string) => {
        const trimmed = sql.trim();
        queries.push(trimmed);
        if (trimmed.includes("UPDATE password_resets SET used_at = NOW()")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async () => ({
        rows: [
          {
            id: "reset-race",
            token_hash: hashOpaqueToken(token),
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-race",
          },
        ],
        rowCount: 1,
      })),
      connect: mock(async () => client),
    } as unknown as Database;

    const service = new ResetPasswordService(db, createLoggerMock());
    await expect(
      service.execute({
        email: "race@example.com",
        token,
        newPassword: "new-password-789",
      }),
    ).rejects.toMatchObject({
      message: "Invalid or expired reset link",
      statusCode: 400,
    });

    expect(queries).toContain("ROLLBACK");
    expect(queries.some((q) => q.includes("UPDATE users"))).toBe(false);
    expect(queries.some((q) => q.includes("UPDATE sessions"))).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rejects missing, expired, or invalid reset tokens before hashing password or opening a transaction", async () => {
    const hashSpy = spyOn(argon2, "hash");
    const connectSpy = mock(async () => {
      throw new Error("should not open transaction");
    });

    const missingDb = {
      query: mock(async () => ({ rows: [], rowCount: 0 })),
      connect: connectSpy,
    } as unknown as Database;
    await expect(
      new ResetPasswordService(missingDb, createLoggerMock()).execute({
        email: "none@example.com",
        token: "tok",
        newPassword: "new-password-123",
      }),
    ).rejects.toMatchObject({ message: "Invalid or expired reset link", statusCode: 400 });

    const expiredDb = {
      query: mock(async () => ({
        rows: [
          {
            id: "reset-exp",
            token_hash: hashOpaqueToken("tok"),
            expires_at: new Date(Date.now() - 60_000),
            user_id: "user-1",
          },
        ],
        rowCount: 1,
      })),
      connect: connectSpy,
    } as unknown as Database;
    await expect(
      new ResetPasswordService(expiredDb, createLoggerMock()).execute({
        email: "exp@example.com",
        token: "tok",
        newPassword: "new-password-123",
      }),
    ).rejects.toMatchObject({ message: "Reset link expired", statusCode: 400 });

    const wrongTokenDb = {
      query: mock(async () => ({
        rows: [
          {
            id: "reset-bad",
            token_hash: hashOpaqueToken("expected-token"),
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-1",
          },
        ],
        rowCount: 1,
      })),
      connect: connectSpy,
    } as unknown as Database;
    await expect(
      new ResetPasswordService(wrongTokenDb, createLoggerMock()).execute({
        email: "bad@example.com",
        token: "wrong-token",
        newPassword: "new-password-123",
      }),
    ).rejects.toMatchObject({ message: "Invalid or expired reset link", statusCode: 400 });

    expect(hashSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });
});
