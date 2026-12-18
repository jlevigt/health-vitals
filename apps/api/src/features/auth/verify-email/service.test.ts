import { describe, expect, it, mock } from "bun:test";
import crypto from "node:crypto";
import type { Database, Logger } from "@health-vitals/platform";
import argon2 from "argon2";
import { hashOpaqueToken } from "../token-hash.ts";
import { VerifyEmailService } from "./service.ts";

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

describe("VerifyEmailService", () => {
  it("verifies SHA-256 token outside transaction then activates user and deletes token atomically", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashOpaqueToken(token);
    const events: string[] = [];

    const client = {
      query: mock(async (sql: string) => {
        const trimmed = sql.trim();
        if (trimmed === "BEGIN") events.push("BEGIN");
        else if (trimmed.includes("UPDATE users SET is_active = true")) events.push("ACTIVATE");
        else if (trimmed.includes("DELETE FROM email_verifications")) events.push("DELETE_TOKEN");
        else if (trimmed === "COMMIT") events.push("COMMIT");
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {
        events.push("RELEASE");
      }),
    };

    let lookupSql = "";
    const db = {
      query: mock(async (sql: string) => {
        lookupSql = sql;
        events.push("SELECT_VERIFICATION");
        return {
          rows: [
            {
              id: "verif-1",
              token_hash: tokenHash,
              expires_at: new Date(Date.now() + 60_000),
              user_id: "user-1",
              is_active: false,
            },
          ],
          rowCount: 1,
        };
      }),
      connect: mock(async () => client),
    } as unknown as Database;

    const service = new VerifyEmailService(db, createLoggerMock());
    const res = await service.execute({ email: "User@Example.COM", token });

    expect(lookupSql).toContain("WHERE LOWER(u.email) = LOWER($1)");
    expect(res).toEqual({ message: "Email verified successfully" });
    expect(events).toEqual([
      "SELECT_VERIFICATION",
      "BEGIN",
      "ACTIVATE",
      "DELETE_TOKEN",
      "COMMIT",
      "RELEASE",
    ]);
  });

  it("supports verifying legacy $argon2id$ email verification tokens", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const legacyHash = await argon2.hash(token);

    const client = {
      query: mock(async () => ({ rows: [], rowCount: 1 })),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async () => ({
        rows: [
          {
            id: "verif-legacy",
            token_hash: legacyHash,
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-legacy",
            is_active: false,
          },
        ],
        rowCount: 1,
      })),
      connect: mock(async () => client),
    } as unknown as Database;

    const service = new VerifyEmailService(db, createLoggerMock());
    const res = await service.execute({ email: "legacy@example.com", token });

    expect(res).toEqual({ message: "Email verified successfully" });
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("returns already verified without opening a DB transaction", async () => {
    const db = {
      query: mock(async () => ({
        rows: [
          {
            id: "verif-1",
            token_hash: hashOpaqueToken("tok"),
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-1",
            is_active: true,
          },
        ],
        rowCount: 1,
      })),
      connect: mock(async () => {
        throw new Error("should not open transaction for already-active user");
      }),
    } as unknown as Database;

    const service = new VerifyEmailService(db, createLoggerMock());
    const res = await service.execute({ email: "active@example.com", token: "tok" });

    expect(res).toEqual({ message: "Email already verified" });
    expect(db.connect).not.toHaveBeenCalled();
  });

  it("rejects missing, expired, or invalid tokens before acquiring a DB transaction", async () => {
    const connectSpy = mock(async () => {
      throw new Error("should not acquire transaction client");
    });

    const missingDb = {
      query: mock(async () => ({ rows: [], rowCount: 0 })),
      connect: connectSpy,
    } as unknown as Database;
    await expect(
      new VerifyEmailService(missingDb, createLoggerMock()).execute({
        email: "missing@example.com",
        token: "tok",
      }),
    ).rejects.toMatchObject({ message: "Invalid verification request", statusCode: 400 });

    const expiredDb = {
      query: mock(async () => ({
        rows: [
          {
            id: "verif-exp",
            token_hash: hashOpaqueToken("tok"),
            expires_at: new Date(Date.now() - 60_000),
            user_id: "user-1",
            is_active: false,
          },
        ],
        rowCount: 1,
      })),
      connect: connectSpy,
    } as unknown as Database;
    await expect(
      new VerifyEmailService(expiredDb, createLoggerMock()).execute({
        email: "exp@example.com",
        token: "tok",
      }),
    ).rejects.toMatchObject({ message: "Token expired", statusCode: 400 });

    const invalidDb = {
      query: mock(async () => ({
        rows: [
          {
            id: "verif-bad",
            token_hash: hashOpaqueToken("correct-token"),
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-1",
            is_active: false,
          },
        ],
        rowCount: 1,
      })),
      connect: connectSpy,
    } as unknown as Database;
    await expect(
      new VerifyEmailService(invalidDb, createLoggerMock()).execute({
        email: "bad@example.com",
        token: "wrong-token",
      }),
    ).rejects.toMatchObject({ message: "Invalid token", statusCode: 400 });

    expect(connectSpy).not.toHaveBeenCalled();
  });

  it("rolls back and releases client if transaction update fails", async () => {
    const token = "valid-token";
    const queries: string[] = [];
    const client = {
      query: mock(async (sql: string) => {
        queries.push(sql.trim());
        if (sql.includes("DELETE FROM email_verifications")) {
          throw new Error("delete failed");
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async () => ({
        rows: [
          {
            id: "verif-1",
            token_hash: hashOpaqueToken(token),
            expires_at: new Date(Date.now() + 60_000),
            user_id: "user-1",
            is_active: false,
          },
        ],
        rowCount: 1,
      })),
      connect: mock(async () => client),
    } as unknown as Database;

    await expect(
      new VerifyEmailService(db, createLoggerMock()).execute({
        email: "user@example.com",
        token,
      }),
    ).rejects.toThrow("delete failed");

    expect(queries).toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
