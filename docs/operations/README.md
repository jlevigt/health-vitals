# Operational Runbooks

Production operational procedures for **Health Vitals**' Split Managed Stack (Vercel, Fly.io, Neon PostgreSQL & Object Storage, CloudAMQP, Resend, Google Gemini).

---

## 1. Production Release Rollback (Immutable Fly.io Images)

Database schema migrations are strictly **forward-only expand-and-contract** ([ADR 0002](../adr/0002-per-file-advisory-locked-migrations.md)), so rolling back `apps/api` and `apps/worker` to the previous release SHA requires **no** `down` SQL migration.

### Option A — Automated GitHub Actions Rollback (Preferred)
1. Identify the last known-good 40-character commit SHA on `main` (listed in the previous green **Deploy Production** job summary).
2. Trigger [`.github/workflows/deploy-production.yml`](../../.github/workflows/deploy-production.yml) via **Actions → Deploy Production → Run workflow** with:
   - `rollback_sha`: `<40-char-known-good-sha>`
3. The workflow skips image builds and DB migrations, redeploys `registry.fly.io/health-vitals-worker:<sha>` and `registry.fly.io/health-vitals-api:<sha>` (`--ha=false`), and verifies `https://api.binderlex.com/health` reports `version == <sha>` with `db`, `storage`, and `queue` all `"connected"`.

### Option B — CLI Emergency Rollback (If GitHub Actions Is Unavailable)
```bash
GOOD_SHA="<40-char-known-good-sha>"
flyctl deploy --ha=false --config infra/fly/worker.toml --image "registry.fly.io/health-vitals-worker:${GOOD_SHA}" --env "APP_VERSION=${GOOD_SHA}" --yes
flyctl deploy --ha=false --config infra/fly/api.toml --image "registry.fly.io/health-vitals-api:${GOOD_SHA}" --env "APP_VERSION=${GOOD_SHA}" --yes
curl -sS https://api.binderlex.com/health | jq .
```

*(For frontend regressions on `binderlex.com`, promote the previous deployment via Vercel Dashboard or `vercel rollback`.)*

---

## 2. Stuck Worker Lease & Failed Extraction Recovery

### Automatic Recovery Lifecycle ([`apps/worker/src/recovery.ts`](../../apps/worker/src/recovery.ts))
- `files.status` progresses through `CREATED -> QUEUED -> PROCESSING -> SUCCEEDED | FAILED_RETRYABLE | FAILED_TERMINAL`.
- On job start, the worker locks the row (`SELECT ... FOR UPDATE`), increments `processing_attempts`, and sets a `180 s` `processing_lease_expires_at` renewed every `60 s`.
- Every `120 s`, `recoverStaleAndOrphanedJobs` (`FOR UPDATE SKIP LOCKED`, `batchSize = 20`):
  1. Requeues expired `PROCESSING` leases (`processing_lease_expires_at < now()`) back to `QUEUED` and republishes to `file_processing` if `processing_attempts < 3` (`MAX_PROCESSING_ATTEMPTS`), or marks `FAILED_TERMINAL` (`error_code = 'MAX_ATTEMPTS_EXCEEDED'`) once attempts reach `3`.
  2. Republishes orphaned `QUEUED` rows older than `2 minutes` (e.g., if a post-commit AMQP publish failed).

### Inspecting Failed or Backlogged Jobs (Read-Only SQL)
```sql
SELECT status, error_code, COUNT(*) AS files_count
FROM files
GROUP BY status, error_code
ORDER BY files_count DESC;

SELECT f.id, f.status, f.error_code, f.processing_attempts, f.enqueued_at,
       l.provider, l.model, l.error_code AS llm_error, l.latency_ms
FROM files f
LEFT JOIN llm_requests l ON l.file_id = f.id
WHERE f.status IN ('FAILED_RETRYABLE', 'FAILED_TERMINAL', 'PROCESSING')
ORDER BY f.created_at DESC
LIMIT 25;
```

### Manual Requeue After Fixing an Upstream Outage or Quota Exhaustion
To safely re-enqueue `FAILED_RETRYABLE` (or specific `FAILED_TERMINAL` `MAX_ATTEMPTS_EXCEEDED`) rows after resolving a Gemini/Storage outage, reset them to `QUEUED` — the running worker's 120-second `republishOrphanedQueued` sweep will automatically publish them to RabbitMQ without manual AMQP scripts:
```sql
UPDATE files
SET status = 'QUEUED',
    error_code = NULL,
    processing_attempts = 0,
    processing_attempt_id = NULL,
    processing_lease_expires_at = NULL,
    enqueued_at = now() - interval '3 minutes'
WHERE id = '<target-file-uuid>'
  AND status IN ('FAILED_RETRYABLE', 'FAILED_TERMINAL');
```

---

## 3. Neon Point-in-Time Recovery (PITR)

Neon retains copy-on-write history for both PostgreSQL and branch-scoped `lab-reports` Object Storage ([`neon.ts`](../../neon.ts)):

1. **Create a recovery branch from a pre-incident timestamp** (non-destructive; verify data before switching traffic):
   ```bash
   neonctl branches create --project-id <PROJECT_ID> --name recovery-verify --parent main --time "2026-12-24T12:00:00Z"
   neonctl connection-string recovery-verify --project-id <PROJECT_ID>
   ```
2. Inspect the `recovery-verify` branch to confirm row integrity.
3. Either selectively export/backfill affected rows into `main` or perform an instant branch restore in the Neon Console / `neonctl branches restore`, then verify `/health` and run `bun run migration:run` against `DATABASE_URL_DIRECT` if restoring prior to a recent schema migration.

---

## 4. Secret Rotation & Least-Privilege Segregation

Runtime environment schemas in [`packages/platform/src/config/env.ts`](../../packages/platform/src/config/env.ts) and [`scripts/check-infra-config.ts`](../../scripts/check-infra-config.ts) enforce strict secret segregation:

| Secret | Target Scope | Rotation Command |
| :--- | :--- | :--- |
| `SECRET_JWT_KEY`, `RESEND_API_KEY` | **API only** (`health-vitals-api`) | `flyctl secrets set --app health-vitals-api SECRET_JWT_KEY="..."` |
| `GEMINI_API_KEY` | **Worker only** (`health-vitals-worker`) | `flyctl secrets set --app health-vitals-worker GEMINI_API_KEY="..."` |
| `DATABASE_URL` (`-pooler`), `RABBITMQ_URL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | **API + Worker** | Set on both `health-vitals-api` and `health-vitals-worker` via `flyctl secrets set` |
| `DATABASE_URL_DIRECT`, `FLY_API_TOKEN_API`, `FLY_API_TOKEN_WORKER` | **GitHub `production` Environment only** | Rotate in GitHub repo **Settings → Environments → production** (`flyctl tokens create deploy --app <app> -x 2160h`) |

> [!IMPORTANT]
> Rotating `SECRET_JWT_KEY` immediately invalidates in-flight 15-minute access JWTs; clients automatically recover transparently via their HttpOnly `refreshToken` session cookie (`POST /auth/refresh`).

---

## 5. OpenTofu IaC Drift Check & State Safety

Cloudflare DNS, Neon project/compute, CloudAMQP, Vercel, and GitHub governance are declared in split OpenTofu stacks under [`infra/tofu/`](../../infra/tofu/README.md) ([ADR 0005](../adr/0005-opentofu-split-managed-stack-iac.md)):

```bash
# Detect out-of-band console edits without mutating live infrastructure
cd infra/tofu/stacks/foundation   # or stacks/platform
tofu init -backend-config=backend.hcl
tofu plan -refresh-only
```

- Always review `tofu plan` before `tofu apply`, verifying **zero unintended replacements** on stateful resources (`neon_project`, `cloudamqp_instance`, protected by `prevent_destroy = true`).
- Never commit `*.tfstate*`, `*.tfplan`, non-example `*.tfvars`, or `backend.hcl` (verified by `.gitignore` and `bun run infra:check`).

