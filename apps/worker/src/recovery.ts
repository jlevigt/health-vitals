/**
 * Stale-Lease & Orphaned-Queue Recovery Sweep
 *
 * Recovers jobs that were interrupted by forced termination (SIGKILL/OOM/host crash),
 * failed RabbitMQ publishes, or rate-limit requeues without ever mutating an active
 * unexpired lease.
 */

import { type FileProcessJobPayload, FileStatus } from "@health-vitals/contracts";
import {
  Buckets,
  type Database,
  type Logger,
  publishJob,
  type QueueChannel,
  Queues,
  type StorageClient,
} from "@health-vitals/platform";
import { MAX_PROCESSING_ATTEMPTS } from "./consumers/ai-extraction/handler.ts";

export const DEFAULT_ABANDONED_UPLOAD_TTL_MINUTES = 60;

export interface CleanupAbandonedUploadsOptions {
  ttlMinutes?: number;
  batchSize?: number;
}

export interface RecoveryOptions {
  orphanThresholdMinutes?: number;
  batchSize?: number;
  storage?: StorageClient;
  uploadsBucket?: string;
  abandonedUploadTtlMinutes?: number;
}

export interface RecoveryResult {
  requeuedExpiredLeases: number;
  terminatedExhausted: number;
  republishedOrphanedQueued: number;
  cleanedAbandonedUploads: number;
  hasRemainingPendingWork: boolean;
}

interface AbandonedUploadRow {
  id: string;
  object_key: string;
  user_id: string;
}

interface ExpiredLeaseRow {
  id: string;
  object_key: string;
  user_id: string;
  processing_attempts: number;
}

interface OrphanedQueuedRow {
  id: string;
  object_key: string;
  user_id: string;
}

async function safeRollback(client: Awaited<ReturnType<Database["connect"]>>): Promise<void> {
  try {
    await client.query("ROLLBACK");
  } catch {
    // Ignore rollback errors
  }
}

async function recoverExpiredLeases(
  db: Database,
  channel: QueueChannel,
  batchSize: number,
): Promise<{ requeuedExpiredLeases: number; terminatedExhausted: number }> {
  let requeuedExpiredLeases = 0;
  let terminatedExhausted = 0;
  const toPublish: FileProcessJobPayload[] = [];
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const expiredResult = await client.query<ExpiredLeaseRow>(
      `SELECT id, object_key, user_id, processing_attempts
       FROM files
       WHERE status = $1
         AND processing_lease_expires_at IS NOT NULL
         AND processing_lease_expires_at < now()
       FOR UPDATE SKIP LOCKED
       LIMIT $2`,
      [FileStatus.PROCESSING, batchSize],
    );

    const now = new Date();
    for (const row of expiredResult.rows) {
      if (row.processing_attempts >= MAX_PROCESSING_ATTEMPTS) {
        await client.query(
          `UPDATE files
           SET status = $1,
               error_code = $2,
               processing_lease_expires_at = NULL,
               processed_at = now()
           WHERE id = $3`,
          [FileStatus.FAILED_TERMINAL, "MAX_ATTEMPTS_EXCEEDED", row.id],
        );
        terminatedExhausted++;
      } else {
        await client.query(
          `UPDATE files
           SET status = $1,
               processing_attempt_id = NULL,
               processing_lease_expires_at = NULL,
               enqueued_at = $2
           WHERE id = $3`,
          [FileStatus.QUEUED, now, row.id],
        );
        toPublish.push({
          file_id: row.id,
          object_key: row.object_key,
          user_id: row.user_id,
          enqueued_at: now.toISOString(),
        });
        requeuedExpiredLeases++;
      }
    }

    await client.query("COMMIT");
  } catch (error: unknown) {
    await safeRollback(client);
    throw error;
  } finally {
    client.release();
  }

  for (const job of toPublish) {
    await publishJob(channel, Queues.FILE_PROCESSING, job);
  }

  return { requeuedExpiredLeases, terminatedExhausted };
}

async function republishOrphanedQueued(
  db: Database,
  channel: QueueChannel,
  orphanThresholdMinutes: number,
  batchSize: number,
): Promise<{ republishedOrphanedQueued: number; stillPending: boolean }> {
  const orphanClient = await db.connect();
  const orphanPayloads: FileProcessJobPayload[] = [];
  let republishedOrphanedQueued = 0;
  let stillPending = false;

  try {
    await orphanClient.query("BEGIN");

    const orphanResult = await orphanClient.query<OrphanedQueuedRow>(
      `SELECT id, object_key, user_id
       FROM files
       WHERE status = $1
         AND enqueued_at IS NOT NULL
         AND enqueued_at < now() - ($2 * interval '1 minute')
       FOR UPDATE SKIP LOCKED
       LIMIT $3`,
      [FileStatus.QUEUED, orphanThresholdMinutes, batchSize],
    );

    const now = new Date();
    for (const row of orphanResult.rows) {
      await orphanClient.query(`UPDATE files SET enqueued_at = $1 WHERE id = $2`, [now, row.id]);
      orphanPayloads.push({
        file_id: row.id,
        object_key: row.object_key,
        user_id: row.user_id,
        enqueued_at: now.toISOString(),
      });
      republishedOrphanedQueued++;
    }

    await orphanClient.query("COMMIT");

    const pendingResult = await orphanClient.query<{ has_pending: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM files
         WHERE status = $1 OR status = $2
       ) AS has_pending`,
      [FileStatus.PROCESSING, FileStatus.QUEUED],
    );
    stillPending = Boolean(pendingResult.rows[0]?.has_pending);
  } catch (error: unknown) {
    await safeRollback(orphanClient);
    throw error;
  } finally {
    orphanClient.release();
  }

  for (const job of orphanPayloads) {
    await publishJob(channel, Queues.FILE_PROCESSING, job);
  }

  return { republishedOrphanedQueued, stillPending };
}

function isMissingStorageObjectError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const errWithCode = error as Error & {
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const code = errWithCode.name || errWithCode.Code;
  const status = errWithCode.$metadata?.httpStatusCode;
  return (
    code === "NoSuchKey" ||
    code === "NotFound" ||
    status === 404 ||
    /not\s*found|no\s*such\s*key/i.test(error.message)
  );
}

async function deleteAbandonedStorageObject(
  storage: StorageClient,
  uploadsBucket: string,
  row: AbandonedUploadRow,
  logger: Logger,
): Promise<void> {
  try {
    await storage.deleteFile(uploadsBucket, row.object_key);
  } catch (storageError: unknown) {
    const errorMessage =
      storageError instanceof Error ? storageError.message : String(storageError);
    const logMessage = isMissingStorageObjectError(storageError)
      ? "Abandoned upload object already missing from storage"
      : "Abandoned upload DB row deleted, but object removal from storage failed";
    logger.warn(logMessage, {
      fileId: row.id,
      objectKey: row.object_key,
      bucket: uploadsBucket,
      error: errorMessage,
    });
  }
}

/**
 * Sweeps abandoned CREATED file rows older than the configured TTL (default 60 min),
 * deletes their DB records under FOR UPDATE SKIP LOCKED, and removes orphaned S3 objects
 * after committing (tolerating already-missing objects with a structured warning).
 */
export async function cleanupAbandonedUploads(
  db: Database,
  storage: StorageClient,
  uploadsBucket: string,
  logger: Logger,
  options?: CleanupAbandonedUploadsOptions,
): Promise<number> {
  const ttlMinutes = options?.ttlMinutes ?? DEFAULT_ABANDONED_UPLOAD_TTL_MINUTES;
  const batchSize = options?.batchSize ?? 20;
  const staleRows: AbandonedUploadRow[] = [];
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const staleResult = await client.query<AbandonedUploadRow>(
      `SELECT id, object_key, user_id
       FROM files
       WHERE status = $1
         AND created_at < now() - ($2 * interval '1 minute')
       FOR UPDATE SKIP LOCKED
       LIMIT $3`,
      [FileStatus.CREATED, ttlMinutes, batchSize],
    );

    for (const row of staleResult.rows) {
      await client.query(`DELETE FROM files WHERE id = $1 AND status = $2`, [
        row.id,
        FileStatus.CREATED,
      ]);
      staleRows.push(row);
    }

    await client.query("COMMIT");
  } catch (error: unknown) {
    await safeRollback(client);
    throw error;
  } finally {
    client.release();
  }

  for (const row of staleRows) {
    await deleteAbandonedStorageObject(storage, uploadsBucket, row, logger);
  }

  if (staleRows.length > 0) {
    logger.info("Cleaned up abandoned CREATED uploads", {
      cleanedAbandonedUploads: staleRows.length,
      ttlMinutes,
      bucket: uploadsBucket,
    });
  }

  return staleRows.length;
}

export async function recoverStaleAndOrphanedJobs(
  db: Database,
  channel: QueueChannel,
  logger: Logger,
  options?: RecoveryOptions,
): Promise<RecoveryResult> {
  const orphanThresholdMinutes = options?.orphanThresholdMinutes ?? 2;
  const batchSize = options?.batchSize ?? 20;

  // 1. Recover expired PROCESSING leases safely with FOR UPDATE SKIP LOCKED
  const { requeuedExpiredLeases, terminatedExhausted } = await recoverExpiredLeases(
    db,
    channel,
    batchSize,
  );

  // 2. Republish orphaned QUEUED jobs and check whether any pending work remains
  const { republishedOrphanedQueued, stillPending } = await republishOrphanedQueued(
    db,
    channel,
    orphanThresholdMinutes,
    batchSize,
  );

  // 3. Optionally sweep abandoned CREATED uploads when storage is provided
  const cleanedAbandonedUploads = options?.storage
    ? await cleanupAbandonedUploads(
        db,
        options.storage,
        options.uploadsBucket ?? Buckets.UPLOADS,
        logger,
        {
          ttlMinutes: options.abandonedUploadTtlMinutes,
          batchSize,
        },
      )
    : 0;

  const hasRemainingPendingWork =
    requeuedExpiredLeases > 0 || republishedOrphanedQueued > 0 || stillPending;

  if (
    requeuedExpiredLeases > 0 ||
    terminatedExhausted > 0 ||
    republishedOrphanedQueued > 0 ||
    cleanedAbandonedUploads > 0
  ) {
    logger.info("Stale/orphaned job recovery sweep completed", {
      requeuedExpiredLeases,
      terminatedExhausted,
      republishedOrphanedQueued,
      cleanedAbandonedUploads,
      hasRemainingPendingWork,
    });
  }

  return {
    requeuedExpiredLeases,
    terminatedExhausted,
    republishedOrphanedQueued,
    cleanedAbandonedUploads,
    hasRemainingPendingWork,
  };
}
