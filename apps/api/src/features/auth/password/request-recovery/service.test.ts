import { describe, expect, it, mock } from "bun:test";
import type { Database, Logger } from "@health-vitals/platform";
import { MockMailProvider } from "@health-vitals/platform";
import { hashOpaqueToken } from "../../token-hash.ts";
import { RequestRecoveryService } from "./service.ts";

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

describe("RequestRecoveryService", () => {
  it("stores password reset token as SHA-256 hex digest and sends recovery email", async () => {
    let insertedTokenHash = "";

    let lookupSql = "";

    const db = {
      query: mock(async (sql: string, values?: unknown[]) => {
        if (sql.includes("FROM users WHERE LOWER(email) = LOWER($1)")) {
          lookupSql = sql;
          return { rows: [{ id: "user-1" }], rowCount: 1 };
        }
        if (sql.includes("INSERT INTO password_resets")) {
          insertedTokenHash = String(values?.[1] ?? "");
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
    } as unknown as Database;

    const mailProvider = new MockMailProvider();
    const service = new RequestRecoveryService(db, createLoggerMock(), mailProvider);

    await service.execute({ email: "User@Example.COM" });

    expect(lookupSql).toContain("WHERE LOWER(email) = LOWER($1)");
    expect(mailProvider.sentEmails).toHaveLength(1);
    const sent = mailProvider.sentEmails[0];
    const tokenMatch = sent?.body.match(/token=([0-9a-f]+)/);
    expect(tokenMatch?.[1]).toBeDefined();
    expect(insertedTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(insertedTokenHash).toBe(hashOpaqueToken(tokenMatch?.[1] ?? ""));
  });

  it("silently returns without inserting or emailing when user does not exist", async () => {
    const db = {
      query: mock(async () => ({ rows: [], rowCount: 0 })),
    } as unknown as Database;

    const mailProvider = new MockMailProvider();
    const service = new RequestRecoveryService(db, createLoggerMock(), mailProvider);

    await service.execute({ email: "unknown@example.com" });

    expect(db.query).toHaveBeenCalledTimes(1);
    expect(mailProvider.sentEmails).toHaveLength(0);
  });
});
