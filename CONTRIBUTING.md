# Contributing to Health Vitals

Thank you for contributing to **Health Vitals**. This guide covers local setup, workflows, engineering conventions, testing scopes, and PR safety expectations. For full architecture and agent guidelines, see [`docs/README.md`](./docs/README.md) and [`AGENTS.md`](./AGENTS.md).

## Prerequisites

The workspace toolchain is pinned in [`.mise.toml`](./.mise.toml):

- **Bun** `1.3.12` (package manager, test runner, and runtime)
- **Docker** with Compose v2 (local PostgreSQL 17, RabbitMQ, MinIO, and optional full-stack QA)
- **OpenTofu** `>= 1.8.0` *(optional — only needed when working under [`infra/tofu/`](./infra/tofu/README.md))*

## First-Time Setup

```bash
bun install
bash scripts/setup-hooks.sh
cp .env.example .env
```

> **Security invariant:** Never read, print, commit, or paste `.env*` files (except `.env.example` / `.env.mock`) or `.neon`. The `.githooks/pre-commit` hook blocks secret files and common API key prefixes automatically.

## Local Development Workflows

### Hybrid Default (Recommended)

Run only stateful infrastructure in Docker and start apps natively with fast reload:

```bash
bun run infra:up        # starts postgres, rabbitmq, minio
bun run migration:run   # applies pending forward-only SQL migrations & initializes MinIO

# In separate terminals:
bun --filter @health-vitals/api dev
bun --filter @health-vitals/worker dev
bun --filter @health-vitals/web dev
```

For offline frontend development powered by Mock Service Worker (MSW):

```bash
bun --filter @health-vitals/web dev:mock
```

Stop infrastructure dependencies when finished:

```bash
bun run infra:down
```

### Full-Stack Local QA

To run the complete stack (`traefik`, `migrator`, `api`, `worker`, `web` plus infra) in containers:

```bash
bun run stack:up
bun run stack:down
```

## Branching, Commits & Git Hooks

- Use short-lived feature/fix branches merged via **Squash and Merge** (trunk-based development).
- Running `bash scripts/setup-hooks.sh` installs `.githooks/` via `core.hooksPath`:
  - **`commit-msg`:** Enforces Conventional Commits (`feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`, `ci`, `build`, `revert` with optional scope).
  - **`pre-commit`:** Blocks `.env*`/`.neon` files, scans staged added lines for live secret prefixes, and runs `biome check --staged`.

## Engineering Conventions

- **Strict TypeScript & Biome:** Never use `any`; use generics, `unknown` narrowing, or explicit interfaces. Throw `AppError` subclasses from `@health-vitals/platform` rather than swallowing errors.
- **Workspace DAG (enforced by `bun run arch:check`):**
  - `packages/contracts` and `packages/emails` have zero internal `@health-vitals/*` dependencies; `packages/platform` depends only on `@health-vitals/contracts`.
  - `apps/*` and `apps/jobs/*` never import from each other.
  - Import cross-workspace modules only via declared `package.json` `exports` (never `@health-vitals/*/src/*`).
  - Never read `process.env` outside `packages/platform/src/config/env.ts` (tests excepted) or import `pg`/`amqplib` directly in feature services or worker consumers.
- **Contract-First API & Queues:** Define DTOs, HTTP payloads, RabbitMQ job payloads, and LLM schemas with Zod v4 in `packages/contracts`. Keep OpenAPI (`/openapi.json`, `/docs`), AsyncAPI (`/asyncapi.json`), and MSW mocks aligned.
- **Forward-Only Database Migrations:** Generate migrations with `bun run migration:create <name>`. Never edit applied migrations or include top-level `BEGIN;`/`COMMIT;` (the migrator wraps each file in its own transaction under `pg_advisory_lock(1769100000000)` and verifies SHA-256 checksums).
- **Frontend & i18n:** Use `apps/web/src/api/client.ts` (`fetch`, no `axios`), semantic Tailwind v4 `@theme` tokens (`apps/web/src/index.css`), and keep `pt-BR` and `en-US` locale keys synchronized (`apps/web/src/locales/`).

### AI-Assisted UI/UX Tooling (Optional)

UI/UX design, critique, auditing, and polishing in `apps/web` standardize on **Impeccable** (machine-local global skill—never committed to `.agents/skills/`), paired with the thin repo-local guardrails in [`.agents/skills/frontend-design-system/SKILL.md`](./.agents/skills/frontend-design-system/SKILL.md). Anthropic's standalone `frontend-design` skill is superseded by Impeccable and is not used here.

```bash
# Install or update Impeccable globally (auto-detects supported agent harnesses)
npx impeccable install --global
npx impeccable update

# Verify repo context (PRODUCT.md & apps/web/DESIGN.md) from a fresh clone
impeccable doctor --target apps/web/src
```

- **Committed in git:** [`PRODUCT.md`](./PRODUCT.md), [`apps/web/DESIGN.md`](./apps/web/DESIGN.md), and (once generated) `apps/web/.impeccable/config.json`, `apps/web/.impeccable/design.json`, and `apps/web/.impeccable/critique/ignore.md`.
- **Gitignored local/ephemeral artifacts:** `config.local.json`, `review/`, `mocks/`, `build/`, and `critique/*.md` snapshots.
- **Optional visual exploration:** Google Stitch (Antigravity Marketplace `stitch` plugin) can be used for multi-direction canvas exploration and shares the same `DESIGN.md` spec.

## Testing & Quality Gates

Follow [`docs/engineering/testing-strategy.md`](./docs/engineering/testing-strategy.md) and [`docs/engineering/quality-gates.md`](./docs/engineering/quality-gates.md):

| Command | Scope / Requires |
| :--- | :--- |
| `bun run lint` / `bun run lint:fix` | Biome lint & formatting (`noExplicitAny: "error"`) |
| `bun run arch:check` | Monorepo dependency DAG, import boundaries, `process.env` encapsulation |
| `bun run infra:check` | Production env parity, OpenTofu manifest & hygiene checks, `llm-eval.yml` guardrails |
| `bun run typecheck` | `tsc` across all workspaces + `apps/web` Vite build |
| `bun run test` | Fast default: colocated unit tests (`src/*.test.ts`), arch checks, golden extraction harness (zero `.env`/infra) |
| `bun run test:unit` | Colocated unit tests only |
| `bun run test:integration` | Integration tests (`apps/*/tests/integration/`) requiring local Postgres & RabbitMQ |
| `bun run test:ci` | CI orchestration (`test` + `test:integration`) |
| `bun run test:eval` | Opt-in real Gemini QA evals (`tests/evals/`), reads `GEMINI_API_KEY` from `.env` (use your `health-vitals-qa` key) |
| `bun run test:e2e` | Opt-in system E2E tests (`RUN_E2E=true`) against a running stack |

**Fixture & organization rules:**

- Colocate unit tests next to source files under `src/*.test.ts` (no `__tests__/` directories or `*.unit.test.ts` suffixes).
- Use programmatic synthetic fixtures from [`tests/fixtures/pdfs/index.ts`](./tests/fixtures/pdfs/index.ts) — never reference untracked `.data/` files or add `existsSync` conditional test skips.
- Use `GEMINI_API_KEY` as the single env var name everywhere (differentiated by key value per environment, never `GEMINI_API_KEY_QA`).

## Pull Request & Operational Safety

Before opening a PR, complete [`.github/pull_request_template.md`](./.github/pull_request_template.md):

1. Stay within the issue's **Allowed Scope** (see [`.github/ISSUE_TEMPLATE/task.yml`](./.github/ISSUE_TEMPLATE/task.yml)).
2. Verify mixed-version **N / N+1 backward compatibility** across DB schema (expand-and-contract), RabbitMQ payloads (optional fields with defaults), shared tables, and API/Vercel SPA overlap.
3. Confirm CI's three stages (`quality` → `integration` → `build`) pass with deterministic tests covering your change.
4. Update relevant docs, OpenAPI/AsyncAPI specs, or ADRs under [`docs/adr/`](./docs/adr/README.md) when introducing significant architectural decisions.

For a visual overview of active quality gates, open [`docs/engineering/quality-gates-summary.html`](./docs/engineering/quality-gates-summary.html) in a browser.
