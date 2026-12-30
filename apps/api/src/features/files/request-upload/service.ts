import {
  ErrorCode,
  FILE_MIME_TYPE_EXTENSIONS,
  type FileUploadItem,
  type FileUploadUrlResponse,
  isSupportedFileMimeType,
  type RequestUploadResponse,
  SUPPORTED_FILE_MIME_TYPES,
} from "@health-vitals/contracts";
import type { Database, Logger, StorageClient } from "@health-vitals/platform";
import { AppError, Buckets } from "@health-vitals/platform";
import { v4 as uuidv4 } from "uuid";

const SIGNED_URL_EXPIRES_IN = 3600; // 1 hour
export const DEFAULT_MAX_USER_STORAGE_BYTES = 100 * 1024 * 1024; // 100 MB

export class RequestUploadService {
  constructor(
    private db: Database,
    private storage: StorageClient,
    private logger: Logger,
    private uploadsBucket: string = Buckets.UPLOADS,
    private maxUserStorageBytes: number = DEFAULT_MAX_USER_STORAGE_BYTES,
  ) {}

  async execute(userId: string, files: FileUploadItem[]): Promise<RequestUploadResponse> {
    this.logger.info(`Requesting upload URLs for ${files.length} files`, {
      userId,
    });

    for (const file of files) {
      if (!isSupportedFileMimeType(file.content_type)) {
        throw new AppError(
          `Unsupported file type '${file.content_type}'. Allowed MIME types: ${SUPPORTED_FILE_MIME_TYPES.join(", ")}`,
          400,
          ErrorCode.INVALID_FILE_TYPE,
        );
      }
    }

    const client = await this.db.connect();
    const results: FileUploadUrlResponse[] = [];

    try {
      await client.query("BEGIN");

      // Serialize concurrent quota checks and inserts per user
      await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);

      const incomingBytes = files.reduce((sum, file) => sum + file.size_bytes, 0);
      const usageResult = await client.query<{ used_bytes: string | number | null }>(
        "SELECT COALESCE(SUM(size_bytes), 0) AS used_bytes FROM files WHERE user_id = $1",
        [userId],
      );
      const usedBytes = Number(usageResult.rows[0]?.used_bytes ?? 0);

      if (usedBytes + incomingBytes > this.maxUserStorageBytes) {
        throw new AppError(
          "Storage quota exceeded. Please delete existing files before uploading more.",
          413,
          ErrorCode.STORAGE_QUOTA_EXCEEDED,
        );
      }

      for (const file of files) {
        const fileId = uuidv4();
        const extension = FILE_MIME_TYPE_EXTENSIONS[file.content_type];
        const objectKey = `${userId}/${fileId}${extension}`;
        const expiresAt = new Date(Date.now() + SIGNED_URL_EXPIRES_IN * 1000);

        // Insert file record in CREATED state
        await client.query(
          `INSERT INTO files (id, user_id, original_filename, object_key, size_bytes, status)
           VALUES ($1, $2, $3, $4, $5, 'CREATED')`,
          [fileId, userId, file.original_filename, objectKey, file.size_bytes],
        );

        // Generate signed upload URL
        const uploadUrl = await this.storage.getSignedUploadUrl(
          this.uploadsBucket,
          objectKey,
          SIGNED_URL_EXPIRES_IN,
          file.content_type,
        );

        results.push({
          file_id: fileId,
          object_key: objectKey,
          upload_url: uploadUrl,
          expires_at: expiresAt.toISOString(),
        });
      }

      await client.query("COMMIT");

      this.logger.info(`Created ${results.length} file records with upload URLs`, {
        userId,
        fileIds: results.map((r) => r.file_id),
      });

      return { files: results };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore rollback errors so the original error propagates
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
