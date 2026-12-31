import {
  type ConfirmUploadResponse,
  CorrelationIdSchema,
  ErrorCode,
  type FileProcessJobPayload,
  FileStatus,
} from "@health-vitals/contracts";
import type { Database, Logger, QueueChannel } from "@health-vitals/platform";
import { AppError, publishJob, Queues } from "@health-vitals/platform";
import { injectTraceparent } from "@health-vitals/platform/telemetry";

interface LockedFileRow {
  id: string;
  user_id: string;
  object_key: string;
  status: string;
}

export class ConfirmUploadService {
  constructor(
    private db: Database,
    private logger: Logger,
    private getQueueChannel: () => Promise<QueueChannel>,
  ) {}

  private async transitionFileToQueued(userId: string, fileId: string, now: Date): Promise<string> {
    const client = await this.db.connect();

    try {
      await client.query("BEGIN");

      // Fetch and lock the file record
      const fileResult = await client.query<LockedFileRow>(
        `SELECT id, user_id, object_key, status
         FROM files
         WHERE id = $1
         FOR UPDATE`,
        [fileId],
      );

      if (fileResult.rows.length === 0) {
        throw new AppError("File not found", 404, ErrorCode.FILE_NOT_FOUND);
      }

      const file = fileResult.rows[0];

      // Verify ownership without leaking file existence
      if (file.user_id !== userId) {
        throw new AppError("File not found", 404, ErrorCode.FILE_NOT_FOUND);
      }

      // Validate state transition
      if (file.status !== FileStatus.CREATED) {
        throw new AppError(
          `Cannot confirm upload: file is in '${file.status}' state`,
          400,
          ErrorCode.INVALID_FILE_STATE,
        );
      }

      await client.query(
        `UPDATE files
         SET status = $1, enqueued_at = $2
         WHERE id = $3`,
        [FileStatus.QUEUED, now, fileId],
      );

      await client.query("COMMIT");
      return file.object_key;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore rollback errors
      }
      throw error;
    } finally {
      client.release();
    }
  }

  private async publishWithRetry(
    jobPayload: FileProcessJobPayload,
    log: Logger = this.logger,
  ): Promise<void> {
    try {
      const channel = await this.getQueueChannel();
      await publishJob(channel, Queues.FILE_PROCESSING, jobPayload);
      return;
    } catch (firstError) {
      log.warn("Initial RabbitMQ publish failed; retrying with fresh channel", {
        fileId: jobPayload.file_id,
        message: firstError instanceof Error ? firstError.message : String(firstError),
      });
    }

    const retryChannel = await this.getQueueChannel();
    await publishJob(retryChannel, Queues.FILE_PROCESSING, jobPayload);
  }

  private async revertQueuedToCreated(fileId: string, log: Logger = this.logger): Promise<void> {
    try {
      await this.db.query(
        `UPDATE files
         SET status = $1, enqueued_at = NULL
         WHERE id = $2
           AND status = $3
           AND processing_attempt_id IS NULL`,
        [FileStatus.CREATED, fileId, FileStatus.QUEUED],
      );
    } catch (rollbackError) {
      log.error("Failed to revert file status to CREATED after queue publish failure", {
        fileId,
        error: rollbackError,
      });
    }
  }

  async execute(
    userId: string,
    fileId: string,
    _etag?: string,
    _checksum?: string,
    correlationId?: string,
  ): Promise<ConfirmUploadResponse> {
    const validCorrelationId =
      correlationId && CorrelationIdSchema.safeParse(correlationId).success
        ? correlationId
        : undefined;
    const log = validCorrelationId
      ? this.logger.child({ requestId: validCorrelationId })
      : this.logger;

    log.info(`Confirming upload for file ${fileId}`, { userId, fileId });

    const now = new Date();
    const objectKey = await this.transitionFileToQueued(userId, fileId, now);

    // Publish job after commit so workers never observe an uncommitted QUEUED row
    const traceparent = injectTraceparent();
    const jobPayload: FileProcessJobPayload = {
      file_id: fileId,
      object_key: objectKey,
      user_id: userId,
      enqueued_at: now.toISOString(),
      ...(validCorrelationId ? { correlation_id: validCorrelationId } : {}),
      ...(traceparent ? { traceparent } : {}),
    };

    try {
      await this.publishWithRetry(jobPayload, log);
      log.info(`Job published for file ${fileId}`, { fileId });
    } catch (queueError) {
      log.error("Failed to publish job to queue after retry; reverting file to CREATED", {
        error: queueError,
        fileId,
      });
      await this.revertQueuedToCreated(fileId, log);
      throw new AppError(
        "Failed to enqueue file for processing; please retry",
        503,
        ErrorCode.UPLOAD_ENQUEUE_FAILED,
      );
    }

    return {
      file_id: fileId,
      status: FileStatus.QUEUED,
    };
  }
}
