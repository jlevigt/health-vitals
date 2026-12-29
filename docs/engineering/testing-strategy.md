# Testing Strategy & Organization Standard

Health Vitals standardizes test placement and execution around one guiding principle:

> **Unit tests live next to the implementation they test. Tests that cross architectural, infrastructure, or application boundaries live in dedicated test directories.**

All automated tests run via Bun's native runner (`bun test`). No `bunfig.toml` is used.

---

## 1. Test Organization Standard

| Test Category | Location | Naming / Convention | Infrastructure Required |
| :--- | :--- | :--- | :--- |
| **Unit tests** | Colocated with implementation under `src/` | `*.test.ts` / `*.test.tsx` | None (zero `.env`, DB, broker, or network) |
| **Integration tests** | `<workspace>/tests/integration/` | `*.test.ts` | PostgreSQL, RabbitMQ, and/or S3 storage (`.env`) |
| **Harness tests** | `<workspace>/tests/harness/` | `*.test.ts` | None (uses checked-in fixtures in `tests/fixtures/`) |
| **Architecture tests** | Root `tests/architecture/` | `*.test.ts` | None (static analysis & synthetic temp fixtures) |
| **LLM / Eval tests (QA)** | Root `tests/evals/` | `*.eval.test.ts` | Opt-in `GEMINI_API_KEY` (`health-vitals-qa` value in `.env` / GitHub `qa` env; zero DB/broker; never Ollama) |
| **System E2E tests** | Root `tests/e2e/` | `*.e2e.test.ts` | Running full stack (`bun run stack:up` or hybrid dev) |
| **Browser E2E & A11y tests** | Root `tests/e2e/` | `*.spec.ts` | None by default (MSW mock build & preview); optional `PLAYWRIGHT_BASE_URL` for live stack |
| **Shared test fixtures** | Root `tests/fixtures/` | Programmatic builders (`pdfs/index.ts`, `clinical-extraction/`) | None |
| **Load / performance tests** | Root `tests/load-tests/` | Grafana k6 scripts (`tests/load-tests/k6/*.js`) | Local Docker infra + `k6` (or Docker `grafana/k6`) |

### Conventions & Rules

- **Consistent suffix:** Use `*.test.ts` (or `*.test.tsx` for React DOM tests) for unit, integration, harness, and architecture tests. The directory and execution command convey the test category—do not use redundant suffixes like `*.unit.test.ts`.
- **No `__tests__/` directories:** Colocate unit tests directly beside their source file under `src/`.
- **Owning workspace placement:** Keep tests inside the workspace they verify unless they genuinely exercise cross-workspace behavior (e.g., `tests/architecture/check-architecture.test.ts` and `tests/e2e/system.e2e.test.ts`).
- **No forced symmetry:** Workspaces only carry directories and scripts for the test layers they actually own (e.g., `apps/web` and `packages/contracts` have unit tests only).
- **Zero-env unit guarantee:** Default unit/architecture/harness tests must never eagerly load `apiEnv`, `workerEnv`, `.env`, or open database/broker sockets at module import time. Keep test helpers lazy (e.g., `parseWorkerEnv()` inside `getTestDb()`).
- **No personal data or `existsSync` skips:** All tests use deterministic programmatic synthetic fixtures from `tests/fixtures/pdfs/index.ts` (standard, multi-page/noisy, scanned image-only, password-protected, corrupted, empty). Never scan `.data/` or silently `return` when a file is absent.

---

## 2. Current Monorepo Test Map

- **Unit (`src/*.test.ts`, `src/*.test.tsx`):**
  - `apps/api/src/` — auth services & token hashing, dashboard trends, files controllers/services, health controller (DI-injected), rate-limit middleware, OpenAPI & AsyncAPI specs
  - `apps/worker/src/` — `llm-processor.test.ts`, `pdf-extractor.test.ts`, `recovery.test.ts`, `worker.test.ts`
  - `apps/web/src/` — API client, UI variants, DOM interaction tests (`components/ui/{Button,Input,Modal}.test.tsx` using `src/test/dom.ts`), `i18n.test.ts` (`pt-BR`/`en-US` parity), utility helpers
  - `apps/jobs/migrator/src/` — `index.test.ts` (direct URL guard, checksums, top-level txn guard, validates `database/migrations/*.sql`)
  - `packages/contracts/src/` — `file.test.ts`, `llm.test.ts`
  - `packages/platform/src/` — `config/env.test.ts`, `llm/{biomarker-normalizer,llm,unit-normalizer}.test.ts`, `mail/mail.test.ts`, `queue/rabbitmq.test.ts`
  - `packages/emails/src/` — `render.test.ts`
- **Harness (`packages/platform/tests/harness/`):**
  - `clinical-extraction.test.ts` — golden-dataset regression harness consuming `tests/fixtures/clinical-extraction/`
- **Integration (`apps/*/tests/integration/`):**
  - `apps/api/tests/integration/` — `auth.test.ts`, `upload.test.ts` (Supertest + real Postgres & RabbitMQ)
  - `apps/worker/tests/integration/` — `handler.test.ts`, `llm-processor.test.ts`, `process-file.test.ts` (real Postgres + `pdf-parse`, in-memory `StorageClient` fake, `MockLLMProvider`, synthetic PDFs)
- **LLM QA Evals (`tests/evals/`):**
  - `clinical-extraction.eval.test.ts` — opt-in Gemini extraction accuracy & schema checks using `GEMINI_API_KEY` (`health-vitals-qa` value)
- **Architecture (`tests/architecture/`):**
  - `check-architecture.test.ts` — verifies workspace DAG, exports, `process.env`, and adapter boundaries on the live repo and synthetic fixtures
- **E2E (`tests/e2e/`):**
  - `system.e2e.test.ts` — native Bun `fetch` full-stack smoke test (`RUN_E2E=true`)
  - `playwright.config.ts`, `critical-flows.spec.ts`, `accessibility.spec.ts` — Playwright Chromium browser E2E flows (register/login, PDF upload, reports, dashboard profiles/trends, `pt-BR`/`en-US` switching, mobile drawer) and `@axe-core/playwright` WCAG checks (`critical`/`serious` violations fail)
- **Load Tests (`tests/load-tests/`):**
  - `run.ts`, `seed.ts`, `telemetry.ts`, `k6/*.js`, `breakscale/production-topology.breakscale`

---

## 3. Command Responsibility Matrix

### Root Commands (`package.json`)

| Command | Responsibility | Infrastructure |
| :--- | :--- | :--- |
| `bun run test` | Default fast suite: `test:unit` + `tests/architecture` + `packages/platform/tests/harness` | **None** |
| `bun run test:unit` | Colocated unit tests only (`apps/*/src`, `apps/jobs/*/src`, `packages/*/src`) | **None** |
| `bun run test:integration` | Integration suites (`apps/*/tests/integration`) with `--env-file=.env` | Postgres, RabbitMQ |
| `bun run test:eval` | Opt-in Gemini QA extraction evals (`RUN_LLM_EVALS=true bun test --env-file=.env tests/evals`) | `GEMINI_API_KEY` (`health-vitals-qa`) |
| `bun run test:e2e` | Opt-in system E2E (`RUN_E2E=true bun test tests/e2e/system.e2e.test.ts`) | Full running stack |
| `bun run test:e2e:browser` | Opt-in Playwright browser E2E + axe-core checks (`tests/e2e/*.spec.ts`) | Chromium (uses MSW mock build by default; set `PLAYWRIGHT_BASE_URL` for live stack) |
| `bun run test:ci` | Explicit CI orchestration (`bun run test && bun run test:integration`, zero duplication) | Postgres, RabbitMQ |
| `bun run loadtest` (`:auth`, `:reads`, `:uploads`) | Grafana k6 capacity tests (`tests/load-tests/run.ts`) | Local Docker infra + k6 |

### Workspace Commands

| Workspace | Scripts |
| :--- | :--- |
| `@health-vitals/api` | `test` (`test:unit`), `test:unit`, `test:integration` |
| `@health-vitals/worker` | `test` (`test:unit`), `test:unit`, `test:integration` |
| `@health-vitals/web` | `test` (`test:unit`), `test:unit` |
| `@health-vitals/migrator` | `test` (`test:unit`), `test:unit` |
| `@health-vitals/contracts` | `test` (`test:unit`), `test:unit` |
| `@health-vitals/platform` | `test` (`test:unit && test:harness`), `test:unit`, `test:harness` |
| `@health-vitals/emails` | `test` (`test:unit`), `test:unit` |

### Web DOM Interaction Tests (`apps/web`)

Interactive React 19 UI tests run under `bun test` with `happy-dom`, `@happy-dom/global-registrator`, `@testing-library/react`, and `@testing-library/user-event` — without a `bunfig.toml` preload so non-DOM unit tests across the monorepo keep clean globals (`window`, `document`, `fetch`).

- Call `setupDom()` from `@/test/dom` at the top of each colocated `*.test.tsx` file to register `happy-dom` in `beforeAll`, run `cleanup()` in `afterEach`, and unregister globals in `afterAll`.
- Use queries returned by `render(...)` (or `within(document.body)`) instead of the top-level `screen` export, which binds to `document.body` at module import time.
- Use `createUser()` from `@/test/dom` inside test bodies to create a `userEvent` session bound to the active test document.
- Run web tests directly with:
  ```bash
  bun --filter @health-vitals/web test
  ```
  All `*.test.tsx` files are also executed automatically by root `bun run test` and `bun run test:unit`.

---

## 4. AI / LLM & E2E Opt-In Policy

- **Default CI & Integration:** Use `MockLLMProvider` + in-memory `StorageClient` fake + synthetic PDFs for zero-cost deterministic execution.
- **Live Gemini QA Evals:** Strictly opt-in via `GEMINI_API_KEY` (use the `health-vitals-qa` key locally in `.env` or in the GitHub `qa` Environment; never Ollama) — never part of `test`, `test:unit`, `test:integration`, or `test:ci`:
  ```bash
  bun run test:eval
  ```
  Also triggerable manually via `.github/workflows/llm-eval.yml` (`workflow_dispatch`).
- **System E2E:** Explicitly opt-in via `bun run test:e2e` against a running stack.
- **Browser E2E & Accessibility (Playwright + axe-core):** Run locally with `bun run test:e2e:browser` (builds and serves `apps/web` in deterministic MSW mock mode via `vite build --mode mock && vite preview`, no Docker required). To target a live Docker or staging deployment, set `PLAYWRIGHT_BASE_URL`:
  ```bash
  PLAYWRIGHT_BASE_URL=http://localhost:5173 bun run test:e2e:browser
  ```
  Also triggerable manually via `.github/workflows/e2e-browser.yml` (`workflow_dispatch`).
- **Production Image Hygiene:** `.dockerignore` excludes `tests`, `**/tests`, `**/__tests__`, `**/*.test.ts`, `**/*.test.tsx`, `**/*.spec.ts`, and `.data` so test artifacts (including `tests/load-tests/` and `tests/evals/`) never ship in production containers.
