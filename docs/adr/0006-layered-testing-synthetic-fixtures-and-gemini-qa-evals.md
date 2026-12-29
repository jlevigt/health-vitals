# 0006 — Layered Testing, Synthetic Fixtures & Separated Gemini QA Evaluations

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Previously, automated tests across the monorepo mixed unit, integration, architecture, harness, and real-provider LLM checks, with several concrete smells:

- Tests in `apps/worker/tests/integration/` referenced hardcoded personal file paths and an untracked local `.data/` folder containing real clinical exams, using `existsSync` guards that silently skipped assertions when files were missing.
- Test helpers triggered eager environment loading on import (`fixture-paths.ts` had to be split out from `helpers.ts` just to avoid parsing `workerEnv`).
- Boundaries between fast deterministic checks (mocked LLM), container-backed integration tests, and quota-consuming real provider checks (Google AI Studio / Gemini) were blurred.
- Multiple scattered Compose files (`compose.yml`, `apps/api/compose.yml`, `apps/worker/compose.yml`, `tests/e2e/compose.e2e.yml`) and a monolithic CI workflow made local hybrid dev and PR verification harder to reason about.

## Decision

1. **Standardize layered test scopes across the monorepo** (see [`docs/engineering/testing-strategy.md`](../engineering/testing-strategy.md)):
   - **Unit tests (`*.test.ts`):** Colocated next to source files under `src/` (no `__tests__/` directories or `*.unit.test.ts` suffixes). Zero `.env` or infrastructure required.
   - **Architecture boundary tests (`tests/architecture/`):** Enforce the workspace dependency DAG, import boundaries, and `process.env` encapsulation.
   - **Golden-dataset extraction harness (`packages/platform/tests/harness/`):** Deterministic parser, canonicalizer, and unit-reconciliation checks against anonymized layouts.
   - **Integration tests (`apps/*/tests/integration/`):** Real PostgreSQL & RabbitMQ boundaries with synthetic PDFs and `createInMemoryStorage()` fake (zero external S3 or LLM calls).
   - **Live LLM QA evaluations (`tests/evals/`):** Strictly opt-in (`RUN_LLM_EVALS=true`), targeting real `GeminiProvider` exclusively (never Ollama for production prompt QA).
   - **E2E (`tests/e2e/*.e2e.test.ts`) & Load tests (`tests/load-tests/`):** Opt-in system verification and local Grafana k6 capacity suite.
2. **Zero-`.env` default `bun run test`:** Decouple API controller wiring from container/env singletons via explicit DI, and parse `workerEnv` lazily inside `getTestDb()` in integration helpers so importing test utilities never triggers env validation side effects.
3. **Programmatic synthetic PDF fixtures:** Centralize deterministic PDF 1.4 builders in [`tests/fixtures/pdfs/index.ts`](../../tests/fixtures/pdfs/index.ts) covering standard text reports, noisy multi-page PT-BR reports (thousand dots, decimal commas, health-insurance distractor text), scanned image-only PDFs, password-protected PDFs, corrupted buffers, and empty buffers. Remove all `.data/` reads and `existsSync` conditional test skips.
4. **Isolate live Gemini QA evaluations with a single env var contract:** Execute `tests/evals/` via `bun run test:eval` locally or manually via `.github/workflows/llm-eval.yml` (`workflow_dispatch`, `environment: qa`). Reuse the single env var name `GEMINI_API_KEY` across all environments—differentiated strictly by key value (`health-vitals-qa` in local `.env` / GitHub `qa` Environment vs. `health-vitals-prod` in Fly.io production secrets).
5. **Consolidate local Docker Compose and split CI into 3 clear stages:** Maintain one root [`compose.yml`](../../compose.yml) (infra-only default: `postgres`, `rabbitmq`, `minio`; app stack behind `--profile full-stack`). Split `.github/workflows/ci.yml` into `quality` → `integration` → `build` so fast checks fail immediately and backend images are audited for zero `.env*` and zero test files.

## Consequences

- **Positive:** Fast, reproducible `bun run test` with zero `.env` or Docker setup; zero personal medical data or silent skips in automated tests; clear protection of Gemini free-tier quotas; a single documented local development workflow (hybrid default + `--profile full-stack` QA); readable 3-stage CI pipeline.
- **Trade-offs:** Live LLM accuracy regressions are caught on-demand (`test:eval` / manual `llm-eval.yml`) rather than on every PR; adding new extraction edge cases requires updating programmatic PDF builders in `tests/fixtures/pdfs/index.ts` instead of dropping raw files into `.data/`.

## Implementation References

- [`docs/engineering/testing-strategy.md`](../engineering/testing-strategy.md)
- [`tests/fixtures/pdfs/index.ts`](../../tests/fixtures/pdfs/index.ts)
- [`tests/evals/clinical-extraction.eval.test.ts`](../../tests/evals/clinical-extraction.eval.test.ts)
- [`.github/workflows/llm-eval.yml`](../../.github/workflows/llm-eval.yml)
- [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)
- [`compose.yml`](../../compose.yml)
