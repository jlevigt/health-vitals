import {
  type BulkReprocessFilesResponse,
  CorrelationIdSchema,
  ErrorCode,
  type FileProcessJobPayload,
  FileStatus,
} from "@health-vitals/contracts";
import type { Database, Logger, QueueChannel } from "@health-vitals/platform";
import { AppError, publishJob, Queues } from "@health-vitals/platform";
import { injectTraceparent } from "@health-vitals/platform/telemetry";

interface LockedReprocessFileRow {
  id: string;
  object_key: string;
  status: string;
  has_active_lease: boolean;
}

interface EligibleFileTarget {
  id: string;
  objectKey: string;
}

export class BulkReprocessFilesService {
  constructor(
    private db: Database,
    private logger: Logger,
    private getQueueChannel: () => Promise<QueueChannel>,
  ) {}

  private async resetEligibleFilesInTx(
    userId: string,
    fileIds: string[],
  ): Promise<{ eligible: EligibleFileTarget[]; skippedIds: string[] }> {
    const client = await this.db.connect();

    try {
      await client.query("BEGIN");

      const lockedResult = await client.query<LockedReprocessFileRow>(
        `SELECT
           id,
           object_key,
           status,
           COALESCE(status = 'PROCESSING' AND processing_lease_expires_at > now(), false) AS has_active_lease
         FROM files
         WHERE id = ANY($1::uuid[]) AND user_id = $2
         ORDER BY id
         FOR UPDATE`,
        [fileIds, userId],
      );

      const eligible = lockedResult.rows
        .filter((row) => row.status !== FileStatus.CREATED && !row.has_active_lease)
        .map((row) => ({ id: row.id, objectKey: row.object_key }));

      const eligibleIds = eligible.map((row) => row.id);
      const eligibleSet = new Set(eligibleIds.map((id) => id.toLowerCase()));
      const skippedIds = fileIds.filter((id) => !eligibleSet.has(id.toLowerCase()));

      if (eligibleIds.length > 0) {
        // Deleting existing reports cascades to observations automatically
        await client.query(
          `DELETE FROM reports
           WHERE file_id = ANY($1::uuid[])`,
          [eligibleIds],
        );

        await client.query(
          `UPDATE files
           SET status = $1,
               processing_attempts = 0,
               processing_attempt_id = NULL,
               processing_lease_expires_at = NULL,
               error_code = NULL,
               processed_at = NULL,
               enqueued_at = now()
           WHERE id = ANY($2::uuid[]) AND user_id = $3`,
          [FileStatus.QUEUED, eligibleIds, userId],
        );
      }

      await client.query("COMMIT");
      return { eligible, skippedIds };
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

  private async markEnqueueFailed(fileId: string, log: Logger): Promise<void> {
    try {
      await this.db.query(
        `UPDATE files
         SET status = $1,
             error_code = $2,
             enqueued_at = NULL
         WHERE id = $3
           AND status = $4
           AND processing_attempt_id IS NULL`,
        [FileStatus.FAILED_RETRYABLE, ErrorCode.UPLOAD_ENQUEUE_FAILED, fileId, FileStatus.QUEUED],
      );
    } catch (revertError) {
      log.error("Failed to mark file FAILED_RETRYABLE after reprocess enqueue failure", {
        fileId,
        error: revertError,
      });
    }
  }

  private async publishSingleJob(
    jobPayload: FileProcessJobPayload,
    cachedChannel: QueueChannel | null,
    log: Logger,
  ): Promise<{ published: boolean; channel: QueueChannel | null }> {
    try {
      const channel = cachedChannel ?? (await this.getQueueChannel());
      await publishJob(channel, Queues.FILE_PROCESSING, jobPayload);
      return { published: true, channel };
    } catch (firstError) {
      log.warn("Initial RabbitMQ reprocess publish failed; retrying with fresh channel", {
        fileId: jobPayload.file_id,
        message: firstError instanceof Error ? firstError.message : String(firstError),
      });
    }

    try {
      const retryChannel = await this.getQueueChannel();
      await publishJob(retryChannel, Queues.FILE_PROCESSING, jobPayload);
      return { published: true, channel: retryChannel };
    } catch (retryError) {
      log.error("Failed to publish reprocess job after retry; marking file FAILED_RETRYABLE", {
        fileId: jobPayload.file_id,
        error: retryError,
      });
      await this.markEnqueueFailed(jobPayload.file_id, log);
      return { published: false, channel: null };
    }
  }

  private async publishJobs(
    userId: string,
    eligible: EligibleFileTarget[],
    correlationId: string | undefined,
    log: Logger,
  ): Promise<{ queuedIds: string[]; failedIds: string[] }> {
    const queuedIds: string[] = [];
    const failedIds: string[] = [];
    const enqueuedAt = new Date().toISOString();
    let cachedChannel: QueueChannel | null = null;

    const traceparent = injectTraceparent();
    for (const target of eligible) {
      const jobPayload: FileProcessJobPayload = {
        file_id: target.id,
        object_key: target.objectKey,
        user_id: userId,
        enqueued_at: enqueuedAt,
        ...(correlationId ? { correlation_id: correlationId } : {}),
        ...(traceparent ? { traceparent } : {}),
      };

      const outcome = await this.publishSingleJob(jobPayload, cachedChannel, log);
      cachedChannel = outcome.channel;
      if (outcome.published) {
        queuedIds.push(target.id);
      } else {
        failedIds.push(target.id);
      }
    }

    return { queuedIds, failedIds };
  }

  async execute(
    userId: string,
    fileIds: string[],
    correlationId?: string,
  ): Promise<BulkReprocessFilesResponse> {
    const validCorrelationId =
      correlationId && CorrelationIdSchema.safeParse(correlationId).success
        ? correlationId
        : undefined;
    const log = validCorrelationId
      ? this.logger.child({ requestId: validCorrelationId })
      : this.logger;

    const { eligible, skippedIds } = await this.resetEligibleFilesInTx(userId, fileIds);

    if (eligible.length === 0) {
      log.info("Bulk reprocess skipped all requested files", {
        userId,
        skippedCount: skippedIds.length,
      });
      return {
        queued_ids: [],
        skipped_ids: skippedIds,
      };
    }

    const { queuedIds, failedIds } = await this.publishJobs(
      userId,
      eligible,
      validCorrelationId,
      log,
    );

    if (queuedIds.length === 0 && failedIds.length > 0) {
      throw new AppError(
        "Failed to enqueue files for reprocessing; please retry",
        503,
        ErrorCode.UPLOAD_ENQUEUE_FAILED,
      );
    }

    const allSkippedIds = [...skippedIds, ...failedIds];
    log.info("Bulk reprocess queued eligible files", {
      userId,
      queuedCount: queuedIds.length,
      skippedCount: allSkippedIds.length,
    });

    return {
      queued_ids: queuedIds,
      skipped_ids: allSkippedIds,
    };
  }
}
