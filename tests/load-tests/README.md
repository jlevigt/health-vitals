# Health Vitals Local Load-Test Suite

Reproducible local load tests powered by **Grafana k6** and a **Bun/TypeScript** orchestrator. Designed to empirically validate the production bottlenecks modeled in [`docs/engineering/capacity-and-load-testing.md`](../../docs/engineering/capacity-and-load-testing.md) **without ever consuming production Gemini, Resend, or external Ethereal SMTP quotas**.

## Prerequisites

1. Local Docker Compose infrastructure running (`postgres`, `rabbitmq`, `minio`):
   ```bash
   bun run infra:up
   ```
2. A local `.env` file configured for localhost Postgres/RabbitMQ/MinIO.
3. Either a native `k6` binary on `$PATH` **or** Docker (the runner automatically falls back to `grafana/k6:latest` over `--network host`).

## Quick Start

```bash
# Run all 3 scenarios (auth, reads, uploads) with mock LLM & mock mail
bun run loadtest

# Run individual scenarios
bun run loadtest:auth
bun run loadtest:reads
bun run loadtest:uploads
```

## CLI Options (`bun tests/load-tests/run.ts`)

| Flag | Values | Default | Description |
| :--- | :--- | :--- | :--- |
| `--scenario=<name>` | `all`, `auth`, `reads`, `uploads` | `all` | Select which k6 scenario(s) to execute. |
| `--llm=<mode>` | `mock`, `local` | `mock` | Worker LLM backend (`mock` = deterministic 500 ms latency; `local` = local Ollama `llama3.2`). Never uses `google` Gemini. |
| `--mail=<mode>` | `mock`, `smtp` | `mock` | API mail backend (`mock` = in-memory `MockMailProvider`; `smtp` = starts ephemeral local `axllent/mailpit` on `127.0.0.1:1025` via `NodeMailerProvider`). Never touches Resend or `smtp.ethereal.email`. |
| `--fly-limits` | flag | off | Builds and runs API (`256 MB` RAM + `256 MB` swap, `1` vCPU) and Worker (`256 MB` RAM + `512 MB` swap, `1` vCPU) in Docker containers matching `infra/fly/*.toml`. |
| `--upload-rps=<n>` | number | `3` | Arrival rate (uploads/sec) for `upload-burst.js`. |
| `--upload-duration=<d>` | duration | `12s` | Burst window duration for `upload-burst.js`. |
| `--port=<n>` | number | `3200` | Local port for the isolated load-test API instance. |
| `--keep-data` | flag | off | Retain `loadtest_<runId>_%` rows and MinIO objects after the run for inspection. |

## Scenarios

1. **`k6/auth-argon2.js`** — Ramps concurrent VUs against `POST /auth/login` (`2 → 4 → 8 → 12`), rotates per-VU sessions via `POST /auth/refresh`, and bursts `POST /auth/register` to expose Argon2id CPU/RAM saturation and DB transaction contention.
2. **`k6/read-heavy.js`** — Open-model `ramping-arrival-rate` (`10 → 200 req/s`) weighted across `GET /dashboard/:category` (40%), `GET /reports` (25%), `GET /reports/:id/observations` (20%), and `GET /files` (15%) using pre-seeded clinical history (`5` users × `10` reports × `12` observations).
3. **`k6/upload-burst.js`** — Full 3-step async pipeline (`POST /files/uploads` → direct MinIO `PUT` of a valid synthetic clinical PDF → `POST /files/:id/upload-complete`) under burst arrival, followed by post-burst RabbitMQ + Postgres drain monitoring until all files reach `SUCCEEDED`.

## Output & Telemetry

Each run writes structured JSON results (gitignored) to `tests/load-tests/results/latest-summary.json` combining k6 latency/error metrics with 500 ms sidecar telemetry:
- API `/health` memory + Linux `/proc/<pid>` (or `docker stats`) RSS, swap, CPU%, and OOM status
- Worker RSS/swap/CPU%
- RabbitMQ `file_processing` `messages_ready` and `messages_unacknowledged` peaks
- PostgreSQL active connections and `files.status` progression
