import { describe, expect, it, mock } from "bun:test";
import type { Database, Logger, StorageClient } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import { RequestUploadService } from "./service.ts";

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

describe("RequestUploadService", () => {
  it("stores objects at <userId>/<fileId>.pdf inside the configured bucket without redundant prefix", async () => {
    const client = {
      query: mock(async (sql: string) => {
        if (sql.includes("SUM(size_bytes)")) {
          return { rows: [{ used_bytes: "0" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };
    const db = {
      connect: mock(async () => client),
    } as unknown as Database;

    const getSignedUploadUrl = mock(
      async (bucket: string, key: string) => `https://storage.example.com/${bucket}/${key}`,
    );
    const storage = { getSignedUploadUrl } as unknown as StorageClient;

    const service = new RequestUploadService(db, storage, createLoggerMock(), "lab-reports");
    const userId = "dc3bfc69-8a5a-4b85-9ed7-b9eda7dbd5fc";
    const result = await service.execute(userId, [
      {
        original_filename: "blood_panel.pdf",
        size_bytes: 2048,
        content_type: "application/pdf",
      },
    ]);

    expect(result.files).toHaveLength(1);
    const file = result.files[0];
    expect(file.object_key).toBe(`${userId}/${file.file_id}.pdf`);
    expect(file.object_key.startsWith("uploads/")).toBe(false);
    expect(getSignedUploadUrl).toHaveBeenCalledWith(
      "lab-reports",
      `${userId}/${file.file_id}.pdf`,
      3600,
      "application/pdf",
    );
  });

  it("allows uploads when existing plus incoming bytes fit within the per-user quota", async () => {
    const maxQuota = 10_000;
    const queries: string[] = [];
    const client = {
      query: mock(async (sql: string) => {
        queries.push(sql);
        if (sql.includes("SUM(size_bytes)")) {
          return { rows: [{ used_bytes: "6000" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };
    const db = {
      connect: mock(async () => client),
    } as unknown as Database;

    const getSignedUploadUrl = mock(
      async (bucket: string, key: string) => `https://storage.example.com/${bucket}/${key}`,
    );
    const storage = { getSignedUploadUrl } as unknown as StorageClient;

    const service = new RequestUploadService(
      db,
      storage,
      createLoggerMock(),
      "lab-reports",
      maxQuota,
    );
    const result = await service.execute("dc3bfc69-8a5a-4b85-9ed7-b9eda7dbd5fc", [
      { original_filename: "part1.pdf", size_bytes: 2500, content_type: "application/pdf" },
      { original_filename: "part2.pdf", size_bytes: 1500, content_type: "application/pdf" },
    ]);

    expect(result.files).toHaveLength(2);
    expect(getSignedUploadUrl).toHaveBeenCalledTimes(2);
    expect(queries[0]).toBe("BEGIN");
    expect(queries[1]).toBe("SELECT 1 FROM users WHERE id = $1 FOR UPDATE");
    expect(queries[2]).toContain("SUM(size_bytes)");
    expect(queries[3]).toContain("INSERT INTO files");
    expect(queries[4]).toContain("INSERT INTO files");
    expect(queries[5]).toBe("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("throws AppError 413 and does not generate signed URLs when per-user quota is exceeded", async () => {
    const maxQuota = 10_000;
    const queries: string[] = [];
    const client = {
      query: mock(async (sql: string) => {
        queries.push(sql);
        if (sql.includes("SUM(size_bytes)")) {
          return { rows: [{ used_bytes: "7500" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };
    const db = {
      connect: mock(async () => client),
    } as unknown as Database;

    const getSignedUploadUrl = mock(
      async (bucket: string, key: string) => `https://storage.example.com/${bucket}/${key}`,
    );
    const storage = { getSignedUploadUrl } as unknown as StorageClient;

    const service = new RequestUploadService(
      db,
      storage,
      createLoggerMock(),
      "lab-reports",
      maxQuota,
    );

    let caughtError: unknown;
    try {
      await service.execute("dc3bfc69-8a5a-4b85-9ed7-b9eda7dbd5fc", [
        { original_filename: "too_much.pdf", size_bytes: 2501, content_type: "application/pdf" },
      ]);
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(AppError);
    expect((caughtError as AppError).statusCode).toBe(413);
    expect((caughtError as AppError).message).toBe(
      "Storage quota exceeded. Please delete existing files before uploading more.",
    );
    expect(getSignedUploadUrl).not.toHaveBeenCalled();
    expect(queries.slice(0, 3)).toEqual([
      "BEGIN",
      "SELECT 1 FROM users WHERE id = $1 FOR UPDATE",
      "SELECT COALESCE(SUM(size_bytes), 0) AS used_bytes FROM files WHERE user_id = $1",
    ]);
    expect(queries.some((sql) => sql.includes("INSERT INTO files"))).toBe(false);
    expect(queries).toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("preserves the original error and releases the client when ROLLBACK also fails", async () => {
    const client = {
      query: mock(async (sql: string) => {
        if (sql.includes("SUM(size_bytes)")) {
          return { rows: [{ used_bytes: "10000" }], rowCount: 1 };
        }
        if (sql === "ROLLBACK") {
          throw new Error("connection lost during rollback");
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };
    const db = {
      connect: mock(async () => client),
    } as unknown as Database;
    const storage = { getSignedUploadUrl: mock(async () => "") } as unknown as StorageClient;

    const service = new RequestUploadService(db, storage, createLoggerMock(), "lab-reports", 1000);

    let caughtError: unknown;
    try {
      await service.execute("dc3bfc69-8a5a-4b85-9ed7-b9eda7dbd5fc", [
        { original_filename: "a.pdf", size_bytes: 10, content_type: "application/pdf" },
      ]);
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(AppError);
    expect((caughtError as AppError).statusCode).toBe(413);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
