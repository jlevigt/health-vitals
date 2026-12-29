# System Topology

Health Vitals runs in two topologies: a **zero-VPS Split Managed Stack** in production and a self-contained **Docker Compose stack** for local development and integration testing.

---

## 1. Production Request Path

Live HTTP traffic and direct browser-to-storage uploads across managed providers.

```mermaid
flowchart LR
    Browser(["Browser"])
    Web["Web SPA<br/>Vercel"]
    API["API<br/>Fly.io"]
    DB[("PostgreSQL<br/>Neon")]
    Storage[("Object Storage<br/>Neon")]
    Resend["Resend"]

    Browser --> Web
    Browser -->|REST| API
    Browser -.->|presigned PUT| Storage
    API --> DB
    API -->|sign URL| Storage
    API --> Resend
```

---

## 2. Local Request Path (`compose.yml`)

Hybrid local dev starts infrastructure only (`bun run infra:up` → Postgres, RabbitMQ, MinIO) while apps run natively. Running `bun run stack:up` (`--profile full-stack`) adds Traefik, migrator, API, worker, and web in Docker for production-like QA:

```mermaid
flowchart LR
    Browser(["Browser"])
    Traefik["Traefik"]
    Web["Web SPA"]
    API["API"]
    DB[("PostgreSQL")]
    Storage[("MinIO")]

    Browser --> Traefik
    Browser -.->|presigned PUT| Storage
    Traefik --> Web
    Traefik --> API
    API --> DB
    API -->|sign URL| Storage
```

---

## 3. Async Extraction Path (Production & Local)

Identical topology in production and local environments—only the backing providers change (see [Local vs. Production Comparison](#5-local-vs-production-comparison)).

```mermaid
flowchart LR
    API["API"] -->|publish job| Queue[["Message Broker"]]
    Queue -->|consume| Worker["Worker"]
    Worker --> DB[("PostgreSQL")]
    Worker -->|download PDF| Storage[("Object Storage")]
    Worker -->|extract| Gemini["Gemini"]
```

*(Pre-deploy bootstrap: `apps/jobs/migrator` runs once before `api` and `worker` start to apply forward-only SQL migrations to PostgreSQL and initialize the local MinIO bucket/CORS.)*

---

## 4. Key Boundaries

| Boundary | Behavior |
| :--- | :--- |
| **Edge DNS (Cloudflare)** | Routes `binderlex.com` to Vercel, `api.binderlex.com` to Fly.io, and hosts Resend SPF/DKIM/DMARC records ([`infra/tofu/modules/cloudflare-dns/`](../../infra/tofu/modules/cloudflare-dns/main.tf), [`infra/dns/README.md`](../../infra/dns/README.md)). |
| **Direct Browser-to-Storage Upload** | After requesting a presigned PUT URL from the API, the browser streams PDF bytes directly to `lab-reports` object storage, keeping binary payloads out of API memory. |
| **Async Extraction Decoupling** | Upload confirmation enqueues a job and returns `200 OK` (`QUEUED`); `apps/worker` runs PDF parsing and LLM inference asynchronously. |
| **Declarative IaC vs. Runtime Deploy** | Provider resources (DNS, Neon project, CloudAMQP, Vercel, GitHub governance) are declared in [`infra/tofu/`](../../infra/tofu/README.md) ([ADR 0005](../adr/0005-opentofu-split-managed-stack-iac.md)); Fly.io compute stays in `infra/fly/*.toml` + immutable GitHub Actions CD. |
| **Non-Runtime Tooling** | OpenTofu, GitHub Actions, Fly.io remote builders/registry, and Vercel builds run strictly outside request serving—outages do not impact live traffic. |

---

## 5. Local vs. Production Comparison

| Concern | Local (`compose.yml`) | Production (Split Managed Stack) |
| :--- | :--- | :--- |
| **Ingress / TLS** | Traefik v3.6 HTTP (`*.localhost`) | Cloudflare DNS + Vercel TLS (`binderlex.com`) + Fly.io TLS (`api.binderlex.com`) |
| **PostgreSQL** | `postgres:17-alpine` (`sslmode=disable`) | Neon Serverless PostgreSQL (`sslmode=verify-full`, `0.25–2 CU`, 7d preview branch TTL) |
| **Object Storage** | `minio/minio` | Neon Object Storage (`lab-reports` private bucket, [`neon.ts`](../../neon.ts)) |
| **Message Broker** | `rabbitmq:3-management-alpine` (`amqp://`) | CloudAMQP Little Lemur, `us-east-1` (`amqps://`, durable `file_processing` queue) |
| **Backend Compute** | Local Bun watch or Docker Compose | Fly.io `iad`: `health-vitals-api` (`shared-cpu-1x`, 256 MB + 256 MB swap, auto-stop/start, `/health/live` 30s, `SIGTERM` 15s) & `health-vitals-worker` (`shared-cpu-1x`, 256 MB + 512 MB swap, `restart = "always"`, `SIGTERM` 60s) |
| **Frontend Hosting** | Vite dev server (`:5173`) or MSW `dev:mock` | Vercel CDN ([`apps/web/vercel.json`](../../apps/web/vercel.json)) |
| **Email & LLM** | Mock / Nodemailer + Mock / Ollama / Gemini | Resend (`noreply@binderlex.com`) + Google Gemini AI Studio (`gemini-3.5-flash-lite`) |
| **Image Registry** | Local Docker daemon | Fly.io registry (`registry.fly.io`); Docker Hub optional mirror only |

For operational failure modes, stored data classification, and repository config links per provider, see [Infrastructure Inventory](./infrastructure.md).

---

## 6. Production Deploy Pipeline

Automated by [`.github/workflows/deploy-production.yml`](../../.github/workflows/deploy-production.yml) on green `CI` runs on `main` (or manual `workflow_dispatch`):

1. **Build & Push Images:** Build immutable `<git-sha>` Docker images for `api` and `worker` (plus cache/verify `migrator`), verify zero `.env*` files, and push to `registry.fly.io`.
2. **Run Migrations:** Execute one-shot `apps/jobs/migrator` against Neon's direct endpoint (`DATABASE_URL_DIRECT`, `MIGRATOR_INIT_STORAGE=false`).
3. **Deploy Worker:** Roll out `health-vitals-worker` on Fly.io (`--ha=false`).
4. **Deploy API:** Roll out `health-vitals-api` on Fly.io (`--ha=false`).
5. **Smoke Verification:** Verify `/health` and deployed commit SHA plus started Worker Machine image tag.

*(Frontend `apps/web` deploys independently on Vercel from `main`.)*
