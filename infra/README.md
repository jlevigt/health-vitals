# Health Vitals — Production Infrastructure (Split Managed Stack)

Zero-VPS, CLI-first production architecture tracked in this repository. For architecture diagrams and operational failure-mode analysis, see [`docs/architecture/deployment.md`](../docs/architecture/deployment.md) and [`docs/architecture/infrastructure.md`](../docs/architecture/infrastructure.md).

## Tracked Providers Overview

| Concern | Provider | Repository Tracking |
| :--- | :--- | :--- |
| **Database** | Neon (PostgreSQL) | [`neon.ts`](../neon.ts), [`database/migrations/`](../database/migrations/), [`apps/jobs/migrator/`](../apps/jobs/migrator/) |
| **Object Storage** | Neon Object Storage | [`neon.ts`](../neon.ts) (`lab-reports` private bucket via `STORAGE_BUCKET`), [`packages/platform/src/storage/`](../packages/platform/src/storage/) |
| **Message Broker** | CloudAMQP (RabbitMQ) | [`packages/platform/src/queue/rabbitmq.ts`](../packages/platform/src/queue/rabbitmq.ts) (`file_processing` queue), [`infra/production.env.example`](./production.env.example) |
| **Frontend Server** | Vercel | [`apps/web/vercel.json`](../apps/web/vercel.json) |
| **Backend Compute** | Fly.io (`api` + `worker`) | [`infra/fly/api.toml`](./fly/api.toml), [`infra/fly/worker.toml`](./fly/worker.toml), [`infra/fly/deploy.sh`](./fly/deploy.sh) |
| **Email Delivery** | Resend | [`packages/platform/src/mail/resend.ts`](../packages/platform/src/mail/resend.ts), [`packages/emails/`](../packages/emails/), [`infra/dns/README.md`](./dns/README.md) |
| **LLM Provider** | Google Gemini (AI Studio) | [`packages/platform/src/llm/gemini.ts`](../packages/platform/src/llm/gemini.ts), [`packages/contracts/src/llm.ts`](../packages/contracts/src/llm.ts), [`infra/fly/worker.toml`](./fly/worker.toml) |
| **DNS & Domain** | Cloudflare (`binderlex.com`) | [`infra/dns/README.md`](./dns/README.md) |
| **CI/CD** | GitHub Actions | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), [`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml) |
| **Image Registry** | Fly.io Registry *(Docker Hub optional mirror)* | Immutable `<git-sha>` images pushed from GitHub Actions to `registry.fly.io` (Docker Hub not used in deploy path) |

Validate repository infrastructure parity locally or in CI with:

```bash
bun run infra:check
```

---

## 1. Authenticate Provider CLIs (One-time)

```bash
neonctl auth        # Neon PostgreSQL & Object Storage
vercel login        # Vercel Frontend
fly auth login      # Fly.io Compute
```

## 2. Prepare Production Environment Variables

Copy [`infra/production.env.example`](./production.env.example) to `.env.production` (gitignored) and populate all provider credentials before deploying.

## 3. Neon (PostgreSQL & Object Storage)

Project services and per-branch defaults (including the private `health-vitals-uploads` bucket and 7-day preview branch TTL) are declared in [`neon.ts`](../neon.ts).

```bash
neonctl projects list
neonctl connection-string --project-id <PROJECT_ID>

# Run forward-only database migrations against Neon before deploying new API/Worker code
DATABASE_URL="<NEON_CONNECTION_STRING>" bun run migration:run
```

## 4. CloudAMQP (RabbitMQ)

Provision a **Little Lemur** instance in `us-east-1` (Ashburn, co-located with Neon and Fly `iad`) and set `RABBITMQ_URL` (`amqps://...`). The API and Worker automatically assert the durable `file_processing` queue on startup.

## 5. Automated Production CD (GitHub Actions + Fly.io)

Routine deployments are automated by [`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml) (`Build & Push → Migrations → Worker → API → Smoke Tests`) whenever `CI` succeeds on `main` (or via `workflow_dispatch`).

### One-Time GitHub `production` Environment Setup

Create a GitHub Environment named **`production`** restricted to the **`main`** deployment branch policy, and add only these 3 least-privilege secrets:

| Secret | How to Generate |
| :--- | :--- |
| `DATABASE_URL_DIRECT` | Neon direct (unpooled, no `-pooler`) connection string via `neonctl connection-string --project-id <PROJECT_ID>` |
| `FLY_API_TOKEN_API` | `fly tokens create deploy --app health-vitals-api -x 2160h` |
| `FLY_API_TOKEN_WORKER` | `fly tokens create deploy --app health-vitals-worker -x 2160h` |

Runtime application secrets (`DATABASE_URL`, `RABBITMQ_URL`, `STORAGE_*`, `SECRET_JWT_KEY`, `RESEND_API_KEY`, `GEMINI_API_KEY`) stay encrypted directly in Fly.io and are rotated out-of-band:

```bash
fly secrets set --app health-vitals-api KEY=VALUE
fly secrets set --app health-vitals-worker KEY=VALUE
```

### Rollback Procedure

Database migrations are forward-only (expand-and-contract). To roll back API and Worker to a previous known-good commit on `main`, trigger **Deploy Production** via `workflow_dispatch` with `rollback_sha=<40-char-sha>` (skips build and migrations and redeploys immutable `registry.fly.io` images directly).

### Emergency Manual Bootstrap / Fallback

```bash
# Bootstrap or rotate secrets from local .env.production (opt-in)
./infra/fly/deploy.sh --sync-secrets

# Attach custom domain TLS certificate (one-time)
fly certs add api.binderlex.com --app health-vitals-api
```

## 6. Vercel (`apps/web`)

Configure the Vercel project with **Root Directory** = `apps/web` and environment variable `VITE_API_URL=https://api.binderlex.com`.

```bash
vercel link
vercel env ls
vercel --prod
```

## 7. Cloudflare DNS, Resend & Google Gemini (AI Studio)

- **Cloudflare DNS:** Configure web, API, and Resend SPF/DKIM/DMARC records as documented in [`infra/dns/README.md`](./dns/README.md).
- **Resend:** Verify `binderlex.com`, generate a scoped sending API key, and set `RESEND_API_KEY`, `MAIL_PROVIDER=resend`, and `MAIL_FROM`.
- **Google Gemini (AI Studio):** Generate an API key in Google AI Studio and set `GEMINI_API_KEY` (default model `gemini-3.5-flash-lite` is pinned in [`infra/fly/worker.toml`](./fly/worker.toml); model quotas are enforced via `llm_requests`).

## 8. Container Images & Docker Hub (Optional Mirror)

GitHub Actions builds immutable `<git-sha>` images for `apps/api/Dockerfile` and `apps/worker/Dockerfile`, verifies zero `.env*` files are present, pushes them to Fly's private registry (`registry.fly.io`), and deploys via `flyctl deploy --image`. Docker Hub is **not** used in the deployment path.
