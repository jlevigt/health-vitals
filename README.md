# Health Vitals

Comprehensive health metrics management and AI-powered lab report extraction.

## 📂 Repository Structure

```text
/
├── apps/
│   ├── api/            # Express 5 REST API (@health-vitals/api)
│   ├── web/            # React 19 / Vite 8 Frontend (@health-vitals/web)
│   ├── worker/         # Background processing worker (@health-vitals/worker)
│   └── jobs/
│       └── migrator/   # Forward-only DB & S3 migrator (@health-vitals/migrator)
├── packages/
│   ├── contracts/      # Pure types & Zod schemas (@health-vitals/contracts)
│   ├── emails/         # Branded React Email templates (@health-vitals/emails)
│   └── platform/       # Unified platform layer (@health-vitals/platform)
├── tests/
│   ├── architecture/   # Monorepo-wide architecture boundary tests
│   ├── e2e/            # End-to-end system tests (*.e2e.test.ts)
│   ├── evals/          # Opt-in real Gemini QA accuracy evaluations (GEMINI_API_KEY in .env / qa env)
│   ├── fixtures/       # Shared programmatic PDF builders & clinical extraction datasets
│   └── load-tests/     # Local Grafana k6 & Breakscale capacity test suite
├── database/           # Timestamped forward-only SQL migrations
├── docs/               # Architecture, contracts, engineering, design system, operations & ADRs
├── infra/              # Production deployment configs (Fly.io, OpenTofu IaC, DNS, env contract)
├── compose.yml         # Root Docker Compose (infra-only default; --profile full-stack for QA)
├── neon.ts             # Neon Postgres & Object Storage config
└── README.md
```

## 🛠️ Tech Stack

- **Runtime:** [Bun](https://bun.sh/) (`1.3.12`, pinned in `.mise.toml`)
- **Backend:** Express 5, TypeScript 6, PostgreSQL, Pino Logger
- **Frontend:** React 19, Vite 8, Recharts, Tailwind CSS 4, i18next (`pt-BR` / `en-US`)
- **Emails:** React Email v6, Resend
- **AI:** Google Gemini (Generative AI) / Ollama
- **Local Infra:** Docker Compose, Traefik, PostgreSQL, RabbitMQ, MinIO
- **Production Infra:** Vercel (`web`), Neon (PostgreSQL + Object Storage), CloudAMQP (RabbitMQ), Fly.io (`api` + `worker`), Cloudflare (DNS)

## ⚙️ Quick Start

### 1. Prerequisites

Ensure you have [Bun](https://bun.sh/) (or [`mise`](https://mise.jdx.dev/)) and [Docker](https://www.docker.com/) installed.

### 2. Installation

```bash
bun install
bash scripts/setup-hooks.sh
cp .env.example .env
```

### 3. Local Development (Hybrid Default)

Start only infrastructure dependencies (`postgres`, `rabbitmq`, `minio`) in Docker, run migrations, and launch the apps you need natively:

```bash
bun run infra:up
bun run migration:run

# Run apps in separate terminals:
bun --filter @health-vitals/api dev
bun --filter @health-vitals/worker dev
bun --filter @health-vitals/web dev
```

For offline frontend development using Mock Service Worker (MSW):

```bash
bun --filter @health-vitals/web dev:mock
```

### 4. Full-Stack Local QA / Production-like Verification

Use the `full-stack` Compose profile (`traefik`, `migrator`, `api`, `worker`, `web` plus infra):

```bash
bun run stack:up
bun run stack:down
```

## 🧪 Testing & Quality Checks

We follow a standardized layered testing pyramid using `bun test` (see [`docs/engineering/testing-strategy.md`](./docs/engineering/testing-strategy.md)):

- **Unit Tests (`*.test.ts`):** Colocated next to source files under `src/` (zero `.env` or infrastructure required).
- **Harness Tests:** Under `packages/platform/tests/harness/` (golden-dataset clinical extraction regression tests).
- **Architecture Tests:** Under `tests/architecture/` (monorepo dependency and boundary verification).
- **Integration Tests:** Under `apps/*/tests/integration/` (Supertest + real PostgreSQL & RabbitMQ, synthetic PDFs, in-memory storage fake).
- **LLM QA Evals (`test:eval`):** Under `tests/evals/` (opt-in real Gemini accuracy checks using `GEMINI_API_KEY` — set your `health-vitals-qa` key locally in `.env` or in the GitHub `qa` Environment; manual workflow `llm-eval.yml`).
- **E2E Tests:** Under `tests/e2e/system.e2e.test.ts` (opt-in native Bun `fetch` against a running stack).
- **Load Tests:** Under `tests/load-tests/` (Grafana k6 capacity suite).

Run checks from root:

```bash
bun run lint
bun run arch:check
bun run infra:check
bun run typecheck
bun run test               # fast default: unit + architecture + harness (zero infra)
bun run test:unit          # colocated unit tests only
bun run test:integration   # requires local Postgres/RabbitMQ (.env)
bun run test:ci            # explicit CI orchestration (test + test:integration)
bun run test:eval          # opt-in; uses GEMINI_API_KEY from .env (health-vitals-qa)
bun run test:e2e           # opt-in; requires running stack
```

## 📖 Documentation

- [Contributing Guide](./CONTRIBUTING.md)
- [Documentation Hub](./docs/README.md)
- [Architecture & System Topology](./docs/architecture/README.md)
- [Contracts (HTTP OpenAPI & AsyncAPI)](./docs/contracts/README.md)
- [Engineering: Testing, Quality Gates & Capacity](./docs/engineering/README.md) ([HTML Quality Gates Summary](./docs/engineering/quality-gates-summary.html))
- [Design System & Frontend Conventions](./docs/design-system/README.md)
- [Operational Runbooks](./docs/operations/README.md)
- [Architecture Decision Records (ADRs)](./docs/adr/README.md)
- [Production Deployment & IaC](./infra/README.md) · [OpenTofu (`infra/tofu/`)](./infra/tofu/README.md) · [Load Testing Suite](./tests/load-tests/README.md)
