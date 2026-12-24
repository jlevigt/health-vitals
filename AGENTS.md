# Health Vitals

Health metrics management and AI-powered PDF lab report extraction platform.

## Architecture & Tech Stack

- **Monorepo & Runtime:** Bun Workspaces (`apps/*`, `apps/jobs/*`, `packages/*`, pinned in `.mise.toml`), TypeScript 6 (`tsc`), ESM (`"type": "module"`), Biome v2.
- **Applications:**
  - `apps/api`: Express 5 REST API (Argon2id passwords, SHA-256 session/reset token hashes, JWT + HttpOnly refresh cookies, Pino, Supertest).
  - `apps/web`: React 19, Vite 8, Tailwind CSS 4 (`@theme` Clinical Teal tokens), Recharts, i18next (`pt-BR`/`en-US`), MSW.
  - `apps/worker`: RabbitMQ job consumer (`pdf-parse`, lease-fenced LLM structured extraction).
  - `apps/jobs/migrator`: Pre-deploy forward-only PostgreSQL migration & local S3 bucket/CORS initializer.
- **Packages:**
  - `packages/contracts`: Zero-dependency TypeScript types, enums, and Zod v4 schemas.
  - `packages/platform`: Infrastructure adapters (PostgreSQL, RabbitMQ, S3, Pino, Mail [Resend/Nodemailer/Mock], LLM [Google Gemini/Ollama/Mock]), `AppError` hierarchy, and `env.ts`.
  - `packages/emails`: Branded React Email v6 transactional templates.
- **Infrastructure:** Local Docker Compose (`compose.yml`: Traefik, Postgres 17, RabbitMQ, MinIO). Production Split Managed Stack: Vercel (`apps/web`), Neon (PostgreSQL + Object Storage in `neon.ts`), CloudAMQP (RabbitMQ), Fly.io (`apps/api`, `apps/worker`), Cloudflare (DNS), Resend (email).

Canonical documentation hub: [`docs/README.md`](./docs/README.md) (`architecture/`, `adr/`, `api/`, `design-system/`, `operations/`).

## Core Commands

Run from repository root unless noted:

- `bun run lint` / `bun run lint:fix` — Biome lint & format check/fix (`noExplicitAny: "error"`).
- `bun run arch:check` — Validate workspace dependency DAG, import boundaries, and `process.env` encapsulation.
- `bun run infra:check` — Validate production infrastructure manifest & env parity.
- `bun run typecheck` — TypeScript build (`tsc`) across all workspaces.
- `bun run test` — Run unit and integration tests (requires local Postgres/RabbitMQ for integration suites).
- `bun run test:e2e` — Run E2E system test (`RUN_E2E=true`).
- `bun run infra:up` / `bun run infra:down` — Start/stop local Docker Compose stack.
- `bun run migration:create <name>` — Generate timestamped SQL migration in `database/migrations/`.
- `bun run migration:run` — Run pending migrations and initialize local storage via `apps/jobs/migrator`.
- Per-app dev: `bun --filter @health-vitals/api dev`, `bun --filter @health-vitals/worker dev`, `bun --filter @health-vitals/web dev` (or `dev:mock` for offline MSW mode), `bun --filter @health-vitals/emails email:dev`.

## Non-Negotiable Quality Gates & Invariants

1. **Strict TypeScript:** Compile cleanly with `bun run typecheck` and `bun run lint`. Never use `any`; use generics, `unknown` narrowing, or explicit interfaces.
2. **Error Handling:** Never swallow errors silently. Throw `AppError` subclasses from `@health-vitals/platform` and let Express error middleware or worker handlers process them.
3. **Validation First:** Every HTTP payload/query, RabbitMQ job payload, and LLM output must be validated with a Zod schema from `@health-vitals/contracts`.
4. **Monorepo & Dependency Boundaries (enforced by `bun run arch:check`):**
   - `packages/contracts` and `packages/emails` have zero internal `@health-vitals/*` dependencies; `packages/platform` depends only on `@health-vitals/contracts`.
   - `apps/*` and `apps/jobs/*` are dependency-injection roots and must **never** import from each other.
   - Consume cross-workspace modules only through declared `package.json` `exports` (never `@health-vitals/*/src/*`).
   - Feature services and job consumers must use injected `@health-vitals/platform` abstractions (never import `pg` or `amqplib` directly) and never read `process.env` outside `packages/platform/src/config/env.ts`.
5. **Stateless & Rollout-Safe:** Emit structured Pino JSON logs to `stdout`. Keep DB migrations forward-only expand-and-contract and queue payloads backward-compatible across `N / N+1` deploys.
6. **Testing:** Every fix or feature must include tests asserting both happy paths and edge cases.

## Package-Specific Conventions

- **`apps/api`:** Group features in `src/features/<feature>/` (`routes.ts`, `controller.ts`, `service.ts`), wire clients in `src/container.ts`, and keep Zod-generated OpenAPI (`/openapi.json`, `/docs`) and AsyncAPI (`/asyncapi.json`) aligned.
- **`apps/worker`:** Lock `files` rows with `SELECT ... FOR UPDATE`, skip non-`QUEUED` rows, maintain 180s processing leases, and record LLM usage/latency in `llm_requests`.
- **`apps/web`:** Use `src/api/client.ts` (`fetch`, no `axios`), semantic `@theme` tokens (`src/index.css`), synchronized `pt-BR`/`en-US` locales (`src/locales/`), and MSW mocks (`src/mocks/`).
- **`apps/jobs/migrator`:** Holds session-level `pg_advisory_lock(1769100000000)` over a direct connection, verifies SHA-256 checksums of applied migrations, and wraps each pending `.sql` file in its own `BEGIN ... COMMIT` transaction. Never edit applied migrations or add top-level `BEGIN;`/`COMMIT;`.
- **`packages/emails`:** Build React Email templates in `src/emails/`, maintain `src/public.d.ts`, and keep `src/render.test.ts` passing.

## Git, PR & Agent Guardrails

- **Trunk-Based & Scoped:** Short-lived branches merged via Squash and Merge; Conventional Commits & staged secret/format checks enforced by `.githooks/`. Stay strictly within the task Allowed Scope (`.github/ISSUE_TEMPLATE/task.yml`) and never read, print, or commit `.env*` or `.neon`.
- **Skills (`.agents/skills/`):** Read `migration-architect` for DB schema/migrator work, `contract-first-api` for DTO/route/queue/OpenAPI/AsyncAPI changes, and `pr-review` before finalizing changes.
