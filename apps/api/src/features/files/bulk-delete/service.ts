import type { BulkDeleteFilesResponse } from "@health-vitals/contracts";
import { Buckets, type Database, type Logger, type StorageClient } from "@health-vitals/platform";

interface DeletedFileRow {
  id: string;
  object_key: string;
}

export class BulkDeleteFilesService {
  constructor(
    private db: Database,
    private storage: StorageClient,
    private logger: Logger,
    private uploadsBucket: string = Buckets.UPLOADS,
  ) {}

  private async removeObjectSafely(id: string, objectKey: string): Promise<void> {
    try {
      await this.storage.deleteFile(this.uploadsBucket, objectKey);
    } catch (storageError: unknown) {
      this.logger.warn("File record deleted, but object removal from storage failed", {
        fileId: id,
        objectKey,
        error: storageError instanceof Error ? storageError.message : String(storageError),
      });
    }
  }

  async execute(userId: string, fileIds: string[]): Promise<BulkDeleteFilesResponse> {
    // Deleting file rows cascades automatically to reports, observations, and llm_requests
    const result = await this.db.query<DeletedFileRow>(
      `DELETE FROM files
       WHERE id = ANY($1::uuid[]) AND user_id = $2
       RETURNING id, object_key`,
      [fileIds, userId],
    );

    const deletedRows = result.rows;
    const deletedIds = deletedRows.map((row) => row.id);
    const deletedSet = new Set(deletedIds.map((id) => id.toLowerCase()));
    const notFoundIds = fileIds.filter((id) => !deletedSet.has(id.toLowerCase()));

    for (const row of deletedRows) {
      await this.removeObjectSafely(row.id, row.object_key);
    }

    this.logger.info("Bulk deleted files and cascaded clinical records", {
      userId,
      deletedCount: deletedIds.length,
      notFoundCount: notFoundIds.length,
    });

    return {
      deleted_ids: deletedIds,
      not_found_ids: notFoundIds,
    };
  }
}
