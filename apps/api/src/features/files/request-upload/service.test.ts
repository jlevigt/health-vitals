import { describe, expect, it, mock } from "bun:test";
import type { Database, Logger, StorageClient } from "@health-vitals/platform";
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
      query: mock(async () => ({ rows: [], rowCount: 1 })),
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
});
