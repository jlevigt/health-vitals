import { describe, expect, it, mock } from "bun:test";
import { Buckets, type Database, type Logger, type StorageClient } from "@health-vitals/platform";
import { BulkDeleteFilesService } from "./service.ts";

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

describe("BulkDeleteFilesService", () => {
  const idA = "11111111-1111-4111-8111-111111111111";
  const idB = "22222222-2222-4222-8222-222222222222";
  const idC = "33333333-3333-4333-8333-333333333333";

  it("deletes only owned files, reports not_found_ids, and removes S3 objects", async () => {
    const query = mock(async (_sql: string, _params?: unknown[]) => ({
      rowCount: 2,
      rows: [
        { id: idA, object_key: "user-1/file-a.pdf" },
        { id: idC, object_key: "user-1/file-c.pdf" },
      ],
    }));
    const db = { query } as unknown as Database;
    const storage = { deleteFile: mock(async () => {}) } as unknown as StorageClient;
    const logger = createLoggerMock();

    const service = new BulkDeleteFilesService(db, storage, logger);
    const result = await service.execute("user-1", [idA, idB, idC]);

    expect(result).toEqual({
      deleted_ids: [idA, idC],
      not_found_ids: [idB],
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("WHERE id = ANY($1::uuid[]) AND user_id = $2");
    expect(params).toEqual([[idA, idB, idC], "user-1"]);
    expect(storage.deleteFile).toHaveBeenCalledWith(Buckets.UPLOADS, "user-1/file-a.pdf");
    expect(storage.deleteFile).toHaveBeenCalledWith(Buckets.UPLOADS, "user-1/file-c.pdf");
    expect(storage.deleteFile).toHaveBeenCalledTimes(2);
  });

  it("returns all IDs in not_found_ids when none match user ownership", async () => {
    const db = {
      query: mock(async () => ({ rowCount: 0, rows: [] })),
    } as unknown as Database;
    const storage = { deleteFile: mock(async () => {}) } as unknown as StorageClient;

    const service = new BulkDeleteFilesService(db, storage, createLoggerMock());
    const result = await service.execute("user-1", [idA, idB]);

    expect(result).toEqual({
      deleted_ids: [],
      not_found_ids: [idA, idB],
    });
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it("tolerates missing S3 objects with logger.warn and continues deleting remaining objects", async () => {
    const logger = createLoggerMock();
    const db = {
      query: mock(async () => ({
        rowCount: 2,
        rows: [
          { id: idA, object_key: "user-1/missing.pdf" },
          { id: idB, object_key: "user-1/present.pdf" },
        ],
      })),
    } as unknown as Database;
    const storage = {
      deleteFile: mock(async (_bucket: string, key: string) => {
        if (key === "user-1/missing.pdf") {
          throw new Error("NoSuchKey");
        }
      }),
    } as unknown as StorageClient;

    const service = new BulkDeleteFilesService(db, storage, logger);
    const result = await service.execute("user-1", [idA, idB]);

    expect(result).toEqual({
      deleted_ids: [idA, idB],
      not_found_ids: [],
    });
    expect(storage.deleteFile).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
