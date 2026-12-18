-- Migration: add_performance_indexes
-- Created at: 2026-12-18T13:31:38Z
-- Note: Do NOT add top-level BEGIN; or COMMIT; statements.
--       apps/jobs/migrator wraps each migration file in an atomic transaction
--       under a session-level PostgreSQL advisory lock.
--
-- Forward-only additive indexes for read-heavy API queries, storage quota checks,
-- and worker LLM sliding-window rate-limit queries.

CREATE INDEX IF NOT EXISTS idx_files_user_created
  ON files (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_observations_report
  ON observations (report_id);

CREATE INDEX IF NOT EXISTS idx_observations_definition
  ON observations (observation_id);

CREATE INDEX IF NOT EXISTS idx_llm_requests_provider_model_started
  ON llm_requests (provider, model, started_at DESC);
