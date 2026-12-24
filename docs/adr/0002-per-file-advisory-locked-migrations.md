# ADR 0002: Session Advisory-Locked Per-File Forward-Only SQL Migrations

- **Status:** Accepted
- **Date:** 2026-12

## Context

Production deployments target Neon Serverless PostgreSQL (`-pooler` PgBouncer for runtime apps vs direct unpooled endpoint for DDL). Early migrations wrapped SQL files in manual `BEGIN; ... COMMIT;` blocks and executed inside a batch transaction, which complicated partial-failure diagnostics and nested transaction handling.

## Decision

In [`apps/jobs/migrator/src/index.ts`](../../apps/jobs/migrator/src/index.ts):
1. **Direct Endpoint Enforcement:** Reject `-pooler` hostnames in production (`assertDirectConnectionInProduction`) and run migrations against `DATABASE_URL_DIRECT`.
2. **Session Advisory Lock:** Acquire `SELECT pg_advisory_lock(1769100000000)` on a dedicated session connection across the entire migration run.
3. **Immutable SHA-256 Verification First:** Compute raw-byte SHA-256 checksums for all `.sql` files in [`database/migrations/`](../../database/migrations/) and fail before executing any DDL if an already-applied file diverged.
4. **Per-File Atomic Transactions:** Disallow top-level `BEGIN`/`COMMIT`/`ROLLBACK` in new `.sql` files (stripping outer wrappers in memory only for the 4 allowlisted `LEGACY_WRAPPED_MIGRATIONS` so their on-disk SHA-256 checksums never change) and wrap each pending migration + `INSERT INTO migrations` inside its own `BEGIN ... COMMIT`.
5. **Forward-Only Expand-and-Contract:** Never run `down` migrations; roll forward with non-destructive DDL compatible with `vN` and `vN+1` containers.

## Consequences

- **Positive:** Prevents concurrent migrator races, guarantees historical immutability, preserves exact progress if migration `K+1` fails after `K` commits, and avoids PgBouncer transaction-pooling DDL hazards.
- **Trade-off:** Statements incompatible with PostgreSQL transaction blocks (e.g., `CREATE INDEX CONCURRENTLY`) cannot be placed in standard `.sql` files without an explicit non-transactional runner extension.
