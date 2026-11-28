-- Migration: add_file_processing_leases
-- Created at: 2026-11-28T18:37:41Z
-- Note: Do NOT add top-level BEGIN; or COMMIT; statements.
--       apps/jobs/migrator wraps each migration file in an atomic transaction
--       under a session-level PostgreSQL advisory lock.
--
-- Forward-only additive lease & fencing-token columns for safe worker crash recovery.
-- Backward-compatible with vN API and vN Worker (nullable / defaulted columns only).

ALTER TABLE files
  ADD COLUMN IF NOT EXISTS processing_attempt_id UUID,
  ADD COLUMN IF NOT EXISTS processing_lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processing_attempts INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_files_processing_lease
  ON files (processing_lease_expires_at)
  WHERE status = 'PROCESSING';
