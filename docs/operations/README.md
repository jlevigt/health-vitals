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

---

## 6. SLIs, SLOs & Error Budget Policy

Formal service level indicators (SLIs) and objectives (SLOs) govern reliability decisions for the Split Managed Stack:

| Domain | SLI Definition | SLO Target | Window | Error Budget |
| :--- | :--- | :--- | :--- | :--- |
| **API Availability** | Share of non-`/health` HTTP requests returning `< 500` (excluding client `4xx`) | **99.5%** | 30 days rolling | `0.5%` (~3.6 hours/month) |
| **API Latency (p95)** | `http_request_duration_seconds` 95th percentile on API routes | **<= 500 ms** | 7 days rolling | 5% of requests > 500 ms |
| **API Latency (p99)** | `http_request_duration_seconds` 99th percentile on API routes | **<= 1500 ms** | 7 days rolling | 1% of requests > 1500 ms |
| **Extraction Success Rate** | `SUCCEEDED / (SUCCEEDED + FAILED_TERMINAL)` for PDF lab report jobs | **>= 98.0%** | 7 days rolling | `2.0%` terminal failures |
| **Stuck Worker Leases** | Count of `files` rows in `PROCESSING` with `processing_lease_expires_at < now() - interval '5 minutes'` | **0 rows** | Continuous | 0 sustained > 5 min |
| **Lease Recovery Time** | Elapsed time from `processing_lease_expires_at` expiry to requeue or `FAILED_TERMINAL` | **<= 5 min** | Per incident | N/A (hard bound; sweep runs every `120 s`) |

### Error Budget Policy
- **> 50% remaining:** Normal feature velocity and routine releases.
- **20%–50% remaining:** Prioritize reliability fixes and alert tuning alongside feature work; require postmortem action items for any repeat SEV2+.
- **< 20% remaining (or exhausted):** Freeze non-critical feature deploys until the root cause of the burn is mitigated and verified via automated tests or rollback.

---

## 7. Telemetry (Push OpenTelemetry / OTLP) & Local Observability Lab

Both `apps/api` and `apps/worker` use a **push-based OpenTelemetry (`OTLP/HTTP` protobuf)** adapter in [`packages/platform/src/telemetry/`](../../packages/platform/src/telemetry/) for unified **logs, metrics, and distributed traces**.

- **Dormant in Production by Default:** When `OTEL_EXPORTER_OTLP_ENDPOINT` is unset, `initTelemetry()` returns a zero-overhead no-op handle (no exporters, timers, or context managers activated) so production 256 MB Fly Machines pay zero telemetry overhead and require no extra cloud provider.
- **Active Locally (Opt-In Lab):** Start the full self-hosted observability stack with `bun run obs:up` (`docker compose --profile observability`):
  - **Collector:** `otel/opentelemetry-collector-contrib` (`:4318` OTLP/HTTP protobuf, `:4317` gRPC) — explicit `receivers → processors → exporters` pipeline in [`infra/observability/otel-collector.yaml`](../../infra/observability/otel-collector.yaml).
  - **Storage:** `VictoriaMetrics` (`:8428`), `VictoriaLogs` (`:9428`), `VictoriaTraces` (`:10428`).
  - **Visualization:** `Grafana` (`http://localhost:3001`) with auto-provisioned datasources, `trace_id` log↔trace correlation, and the **Health Vitals — Local Observability Overview** dashboard.
- **Run with telemetry enabled (hybrid dev):**
  ```bash
  bun run obs:up
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 bun --filter @health-vitals/api dev
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 bun --filter @health-vitals/worker dev
  ```
- **Run with telemetry enabled (full-stack Compose):**
  ```bash
  OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 bun run stack:up
  ```

### Exported Signals (RED / USE + End-to-End Trace Waterfall)

| Signal | Name | Description |
| :--- | :--- | :--- |
| **Metric** | `http_server_requests_total` | API request count (`method`, `route`, `status_code`; IDs normalized to `:id`) |
| **Metric** | `http_server_request_duration_seconds` | API latency histogram (`5 ms`–`10 s` buckets) |
| **Metric** | `db_pool_connections_{total,idle,active,waiting}` | PostgreSQL pool utilization gauges (`api` and `worker`) |
| **Metric** | `worker_jobs_total` / `worker_job_duration_seconds` | Worker jobs by `outcome` (`succeeded`, `failed`, `rate_limited_*`, `aborted`, `lease_lost`) |
| **Metric** | `worker_active_jobs` | In-flight worker jobs (`UpDownCounter`) |
| **Metric** | `worker_dlq_messages_total` | Poison payloads routed to `file_processing.dlq` (`invalid_json`, `invalid_schema`) |
| **Metric** | `worker_recovery_*` | Stale-lease and orphaned-job recovery sweep counters |
| **Trace** | `<METHOD> <route>` → `rabbitmq.consume file_processing` | Propagated via optional W3C `traceparent` on `FileProcessJobPayload` |
| **Trace** | `worker.lease_claim`, `s3.download_file`, `worker.document_taxonomy`, `llm.extract_biomarkers`, `db.persist_report` | Child spans for every stage of PDF/image lab report extraction |
| **Logs** | Pino JSON + OTLP LogRecords | Automatically enriched with `trace_id` and `span_id` via Pino `mixin` when a span is active |

### Uptime & Degradation Alerting Targets

| Signal | Condition | Severity | Primary Action |
| :--- | :--- | :--- | :--- |
| `GET /health` degraded | HTTP `503` (`message: "DEGRADED"`) or unreachable for **2 consecutive probes** (1–2 min) | **SEV1** | Check which dependency (`db`, `storage`, `queue`) is `"disconnected"`; inspect Fly logs and Neon/CloudAMQP status. |
| API error rate spike | `5xx` rate > **2%** over 5 min | **SEV2** | Inspect recent deploy SHA and consider rollback (Section 1). |
| Stuck worker leases | Any `PROCESSING` row expired > **5 min** | **SEV2** | Verify `health-vitals-worker` Machine is `started`; inspect SQL queries in Section 2. |
| Repeated extraction failures | >= **3** `FAILED_TERMINAL` jobs or DLQ messages within 15 min | **SEV3** | Inspect `llm_requests` error codes and Gemini quota/latency. |
| CD deploy / verify failure | Any stage fails in `deploy-production.yml` | **SEV2** (production outage) / **SEV3** (rollout blocked) | Automated `notify-failure` GitHub Issue opened with stage table and run URL (Section 9). |

---

## 8. Incident Severity Levels (SEV1–SEV4) & Postmortem Template

| Level | Definition | Examples | Response Target | Mitigation Expectation |
| :--- | :--- | :--- | :--- | :--- |
| **SEV1** | Complete production outage or data integrity/security risk | `/health` `503` sustained, auth broken for all users, data loss, secret exposure | **15 min** | Immediate rollback/containment; rotate secrets if compromised |
| **SEV2** | Major feature degraded or SLO burn severely elevated | Worker down/stuck leases, `5xx` > 2%, failed production deploy leaving mismatch | **1 hour** | Roll back or restart affected service; verify recovery |
| **SEV3** | Partial degradation with workaround or elevated retryable errors | Isolated Gemini quota spikes, DLQ messages, single-report failure | **Next business day** | Triage, requeue after upstream fix, track in GitHub Issue |
| **SEV4** | Minor cosmetic or non-urgent operational issue | Non-critical log noise, staging drift, documentation gap | **Backlog** | Address in normal sprint planning |

### Incident Postmortem Template

```markdown
## Postmortem: <Short Incident Title>

- **Date:** YYYY-MM-DD
- **Severity:** SEV1 | SEV2 | SEV3
- **Duration:** <start UTC> – <resolved UTC> (<total minutes>)
- **Release SHA(s):** `<sha>`
- **Owner:** @handle

### Summary
Brief, blameless description of user impact and how the incident was resolved.

### Timeline (UTC)
- `HH:MM` — Trigger / change deployed
- `HH:MM` — Alert fired or issue detected
- `HH:MM` — Mitigation started (rollback / config change / requeue)
- `HH:MM` — Service verified healthy (`/health` OK, backlog drained)

### Impact & SLO Burn
- Requests / users / lab reports affected
- Error budget consumed

### Root Cause & Detection Gap
- What caused the failure?
- Why did existing checks/alerts catch or miss it?

### Action Items
- [ ] <Preventive fix or test> — @owner (target date)
- [ ] <Alerting / runbook improvement> — @owner (target date)
```

---

## 9. CD Failure & Rollback Policy

- **Automated Alerting:** [`.github/workflows/deploy-production.yml`](../../.github/workflows/deploy-production.yml) includes a `notify-failure` job (`if: always() && contains(needs.*.result, 'failure')`, scoped to `permissions: { issues: write }`) using the preinstalled `gh` CLI. Any failure in `prepare`, `build-and-push`, `migrate`, `deploy-worker`, `deploy-api`, or `verify` automatically opens a GitHub Issue summarizing stage outcomes, the workflow run URL, and recovery steps.
- **When to Roll Back Immediately:** Roll back via `rollback_sha` (Section 1) if `deploy-api` or `verify` fails after a rollout, or if `GET /health` returns `503` or `5xx` spikes after a deploy.
- **When to Roll Forward:** Because migrations are forward-only expand-and-contract, a failure during `build-and-push` or `migrate` leaves the previous production Machines untouched — fix the underlying issue on `main` and let the next green CI run deploy cleanly.


