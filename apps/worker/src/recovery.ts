/**
 * Stale-Lease & Orphaned-Queue Recovery Sweep
 *
 * Recovers jobs that were interrupted by forced termination (SIGKILL/OOM/host crash),
 * failed RabbitMQ publishes, or rate-limit requeues without ever mutating an active
 * unexpired lease.
 */

import { type FileProcessJobPayload, FileStatus } from "@health-vitals/contracts";
import {
  type Database,
  type Logger,
  publishJob,
  type QueueChannel,
  Queues,
} from "@health-vitals/platform";
import { MAX_PROCESSING_ATTEMPTS } from "./consumers/ai-extraction/handler.ts";

export interface RecoveryResult {
  requeuedExpiredLeases: number;
  terminatedExhausted: number;
  republishedOrphanedQueued: number;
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

export async function recoverStaleAndOrphanedJobs(
  db: Database,
  channel: QueueChannel,
  logger: Logger,
  options?: { orphanThresholdMinutes?: number; batchSize?: number },
): Promise<RecoveryResult> {
  const orphanThresholdMinutes = options?.orphanThresholdMinutes ?? 2;
  const batchSize = options?.batchSize ?? 20;

  let requeuedExpiredLeases = 0;
  let terminatedExhausted = 0;
  let republishedOrphanedQueued = 0;

  // 1. Recover expired PROCESSING leases safely with FOR UPDATE SKIP LOCKED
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
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors
    }
    throw error;
  } finally {
    client.release();
  }

  for (const job of toPublish) {
    await publishJob(channel, Queues.FILE_PROCESSING, job);
  }

  // 2. Republish orphaned QUEUED jobs (e.g., after publish failure or rate-limit requeue)
  const orphanClient = await db.connect();
  const orphanPayloads: FileProcessJobPayload[] = [];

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
  } catch (error: unknown) {
    try {
      await orphanClient.query("ROLLBACK");
    } catch {
      // Ignore rollback errors
    }
    throw error;
  } finally {
    orphanClient.release();
  }

  for (const job of orphanPayloads) {
    await publishJob(channel, Queues.FILE_PROCESSING, job);
  }

  if (requeuedExpiredLeases > 0 || terminatedExhausted > 0 || republishedOrphanedQueued > 0) {
    logger.info("Stale/orphaned job recovery sweep completed", {
      requeuedExpiredLeases,
      terminatedExhausted,
      republishedOrphanedQueued,
    });
  }

  return {
    requeuedExpiredLeases,
    terminatedExhausted,
    republishedOrphanedQueued,
  };
}
