# ADR 0004: Quota-Safe Local Capacity Validation with Grafana k6 & Bun Orchestration

- **Status:** Accepted
- **Date:** 2026-12

## Context

Validating multi-step stateful flows (`POST /files/uploads` -> direct presigned S3 `PUT` -> `POST /files/:id/upload-complete` -> async RabbitMQ worker drain) and open-arrival-rate saturation required a load generator that avoids Node.js `node_modules` bloat and never consumes production Gemini, Resend, or external SMTP quotas.

## Decision

Adopt **Grafana k6** ([`tests/load-tests/k6/*.js`](../../tests/load-tests/k6/)) orchestrated by a native Bun harness ([`tests/load-tests/run.ts`](../../tests/load-tests/run.ts)):
1. Automatically uses a local `k6` binary when installed or falls back to `grafana/k6:latest` via Docker (`--network host`).
2. Enforces quota safety by running the worker with `LLM_PROVIDER=mock` (or `--llm=local` Ollama) and the API with `MAIL_PROVIDER=mock` (or ephemeral local `axllent/mailpit` SMTP).
3. Supports `--fly-limits` to run API and Worker inside CPU/RAM/swap-capped Docker containers matching [`infra/fly/api.toml`](../../infra/fly/api.toml) and [`infra/fly/worker.toml`](../../infra/fly/worker.toml), capturing 500 ms sidecar RSS/CPU/queue/DB telemetry ([`tests/load-tests/telemetry.ts`](../../tests/load-tests/telemetry.ts)).

## Consequences

- **Positive:** Zero npm dependency bloat, open-model arrival-rate accuracy without coordinated omission, and empirical validation of production memory/pool ceilings on a developer laptop.
- **Trade-off:** k6 scripts run inside k6's embedded JavaScript runtime rather than importing Bun test helpers directly.
