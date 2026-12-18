import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import type { Database, Logger, MailProvider } from "@health-vitals/platform";
import { AppError, MockMailProvider } from "@health-vitals/platform";
import argon2 from "argon2";
import { hashOpaqueToken } from "../token-hash.ts";
import { CreateUserService } from "./service.ts";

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

describe("CreateUserService", () => {
  afterEach(() => {
    mock.restore();
  });

  it("commits and releases DB client BEFORE sending branded verification email with SHA-256 token hash", async () => {
    const events: string[] = [];
    let storedTokenHash: string | undefined;

    const client = {
      query: mock(async (sql: string, values?: unknown[]) => {
        const trimmed = sql.trim();
        if (trimmed === "BEGIN") {
          events.push("BEGIN");
          return { rows: [], rowCount: 0 };
        }
        if (trimmed.includes("INSERT INTO users")) {
          events.push("INSERT_USERS");
          return { rows: [{ id: "user-123", email: "ana+lab@binderlex.com" }], rowCount: 1 };
        }
        if (trimmed.includes("INSERT INTO email_verifications")) {
          events.push("INSERT_VERIFICATIONS");
          storedTokenHash = String(values?.[1] ?? "");
          return { rows: [], rowCount: 1 };
        }
        if (trimmed === "COMMIT") {
          events.push("COMMIT");
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: mock(() => {
        events.push("RELEASE");
      }),
    };

    const db = {
      query: mock(async (sql: string) => {
        if (sql.includes("SELECT id FROM users WHERE LOWER(email) = LOWER($1)")) {
          events.push("PRECHECK_SELECT");
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      }),
      connect: mock(async () => client),
    } as unknown as Database;

    const baseMailProvider = new MockMailProvider();
    const mailProvider: MailProvider = {
      sendMail: mock(async (to: string, subject: string, body: string, text?: string) => {
        events.push("SEND_MAIL");
        await baseMailProvider.sendMail(to, subject, body, text);
      }),
    };

    const service = new CreateUserService(db, createLoggerMock(), mailProvider);

    const user = await service.execute({
      email: "ana+lab@binderlex.com",
      password: "secure-password-123",
    });

    expect(user.id).toBe("user-123");
    expect(events).toEqual([
      "PRECHECK_SELECT",
      "BEGIN",
      "INSERT_USERS",
      "INSERT_VERIFICATIONS",
      "COMMIT",
      "RELEASE",
      "SEND_MAIL",
    ]);

    expect(baseMailProvider.sentEmails).toHaveLength(1);
    const sent = baseMailProvider.sentEmails[0];
    expect(sent?.to).toBe("ana+lab@binderlex.com");
    expect(sent?.subject).toContain("HealthVitals");
    expect(sent?.body).toContain("<!DOCTYPE html");
    expect(sent?.body).toContain("email=ana%2Blab%40binderlex.com");
    expect(sent?.body).toContain("24");
    expect(sent?.text).toBeDefined();
    expect(sent?.text).toContain("email=ana%2Blab%40binderlex.com");
    expect(sent?.text).toContain("HealthVitals");

    const tokenMatch = sent?.body.match(/token=([0-9a-f]+)/);
    expect(tokenMatch?.[1]).toBeDefined();
    expect(storedTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(storedTokenHash).toBe(hashOpaqueToken(tokenMatch?.[1] ?? ""));
  });

  it("fails fast on duplicate email before running Argon2 or acquiring a transaction client", async () => {
    const hashSpy = spyOn(argon2, "hash");

    const db = {
      query: mock(async (sql: string) => {
        if (sql.includes("SELECT id FROM users")) {
          return { rows: [{ id: "existing-id" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      connect: mock(async () => {
        throw new Error("should not acquire transaction client");
      }),
    } as unknown as Database;

    const mailProvider = new MockMailProvider();
    const service = new CreateUserService(db, createLoggerMock(), mailProvider);

    await expect(
      service.execute({
        email: "existing@binderlex.com",
        password: "secure-password-123",
      }),
    ).rejects.toBeInstanceOf(AppError);

    expect(hashSpy).not.toHaveBeenCalled();
    expect(db.connect).not.toHaveBeenCalled();
    expect(mailProvider.sentEmails).toHaveLength(0);
  });

  it("maps concurrent Postgres 23505 unique violations to AppError and skips email", async () => {
    const queries: string[] = [];
    const client = {
      query: mock(async (sql: string) => {
        queries.push(sql.trim());
        if (sql.includes("INSERT INTO users")) {
          const pgError = Object.assign(new Error("duplicate key value"), { code: "23505" });
          throw pgError;
        }
        return { rows: [], rowCount: 0 };
      }),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async () => ({ rows: [], rowCount: 0 })),
      connect: mock(async () => client),
    } as unknown as Database;

    const mailProvider = new MockMailProvider();
    const service = new CreateUserService(db, createLoggerMock(), mailProvider);

    await expect(
      service.execute({
        email: "race@binderlex.com",
        password: "secure-password-123",
      }),
    ).rejects.toMatchObject({
      message: "User already exists",
      statusCode: 400,
    });

    expect(queries).toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(mailProvider.sentEmails).toHaveLength(0);
  });

  it("performs compensating delete when sendMail fails and rethrows the original error", async () => {
    const dbQueries: Array<{ sql: string; values?: unknown[] }> = [];
    const client = {
      query: mock(async (sql: string) => {
        if (sql.includes("INSERT INTO users")) {
          return { rows: [{ id: "user-to-cleanup", email: "fail@binderlex.com" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        dbQueries.push({ sql: sql.trim(), values });
        return { rows: [], rowCount: 0 };
      }),
      connect: mock(async () => client),
    } as unknown as Database;

    const mailError = new Error("Resend 503 unavailable");
    const mailProvider: MailProvider = {
      sendMail: mock(async () => {
        throw mailError;
      }),
    };

    const logger = createLoggerMock();
    const service = new CreateUserService(db, logger, mailProvider);

    await expect(
      service.execute({
        email: "fail@binderlex.com",
        password: "secure-password-123",
      }),
    ).rejects.toBe(mailError);

    expect(client.release).toHaveBeenCalledTimes(1);
    expect(dbQueries).toContainEqual({
      sql: "DELETE FROM users WHERE id = $1 AND is_active = false",
      values: ["user-to-cleanup"],
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("logs a warning if compensating cleanup fails and still rethrows original mail error", async () => {
    const client = {
      query: mock(async (sql: string) => {
        if (sql.includes("INSERT INTO users")) {
          return { rows: [{ id: "user-cleanup-err", email: "err@binderlex.com" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: mock(() => {}),
    };

    const db = {
      query: mock(async (sql: string) => {
        if (sql.includes("DELETE FROM users")) {
          throw new Error("db connection lost");
        }
        return { rows: [], rowCount: 0 };
      }),
      connect: mock(async () => client),
    } as unknown as Database;

    const mailError = new Error("SMTP timeout");
    const mailProvider: MailProvider = {
      sendMail: mock(async () => {
        throw mailError;
      }),
    };

    const logger = createLoggerMock();
    const service = new CreateUserService(db, logger, mailProvider);

    await expect(
      service.execute({
        email: "err@binderlex.com",
        password: "secure-password-123",
      }),
    ).rejects.toBe(mailError);

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
