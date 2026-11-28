# Deployment Topology (C4 Deployment)

Health Vitals runs in two topologies: a **zero-VPS Split Managed Stack** in production and a self-contained **Docker Compose stack** for local development and integration testing.

---

## 1. Production Runtime Hosting (Split Managed Stack)

Live traffic and background processing across managed cloud providers.

```mermaid
flowchart LR
    User["User Browser"] -->|"binderlex.com"| Vercel["Vercel (Web SPA)"]
    User -->|"api.binderlex.com"| FlyAPI["Fly.io (API)"]
    FlyAPI --> NeonDB[("Neon PostgreSQL")]
    FlyAPI --> NeonS3[("Neon Object Storage")]
    FlyAPI --> CloudAMQP["CloudAMQP"]
    CloudAMQP --> FlyWorker["Fly.io (Worker)"]
    FlyWorker --> NeonDB
    FlyWorker --> NeonS3
```

*(External SaaS integrations not shown to keep arrows clean: **Cloudflare DNS** resolves `binderlex.com` / `api.binderlex.com`; **Fly.io API** sends transactional email via **Resend**; **Fly.io Worker** calls **Google Gemini AI Studio**.)*

---

## 2. Production Deploy Pipeline

Automated GitHub Actions CD pipeline ([`.github/workflows/deploy-production.yml`](../../.github/workflows/deploy-production.yml)) triggered on green `CI` runs on `main` (or controlled `workflow_dispatch`), ensuring all container images build cleanly before forward-only migrations execute against Neon's direct endpoint and before Worker and API roll out sequentially.

```mermaid
flowchart LR
    CI["GitHub Actions (Green CI on main)"] --> BuildPush["1. Build & Push SHA Images (registry.fly.io)"]
    BuildPush --> Migrate["2. One-Shot Migrator (Neon Direct)"]
    Migrate --> Worker["3. Deploy Worker (Fly.io, --ha=false)"]
    Worker --> API["4. Deploy API (Fly.io, --ha=false)"]
    API --> Verify["5. Smoke Verification (/health + SHA)"]
```

*(Frontend `apps/web` deploys independently on Vercel from `main`.)*

---

## 3. Local Development Stack (`compose.yml`)

Self-contained local stack for development and integration tests.

```mermaid
flowchart LR
    Browser["Browser"] --> Traefik["Traefik (:80)"]
    Traefik --> Web["apps/web"]
    Traefik --> API["apps/api"]
    API --> PG[("Postgres 17")]
    API --> MinIO[("MinIO")]
    API --> RMQ["RabbitMQ 3"]
    RMQ --> Worker["apps/worker"]
```

*(In Docker Compose, `apps/jobs/migrator` runs once after `postgres` is healthy and before `api` and `worker` start.)*

---

## Environment Comparison

| Aspect | Local Development (`compose.yml`) | Production (Split Managed Stack) |
| :--- | :--- | :--- |
| **Ingress / TLS** | Traefik v3.6 HTTP (`*.localhost`) | Cloudflare DNS + Vercel TLS (`binderlex.com`) + Fly.io Let's Encrypt (`api.binderlex.com`) |
| **PostgreSQL** | Docker `postgres:17-alpine` | Neon Serverless PostgreSQL (`sslmode=require`, 7d preview branch TTL in `neon.ts`) |
| **Object Storage** | Docker `minio/minio` | Neon Object Storage (`uploads` private bucket in `neon.ts`; deliberate cutover to `lab-reports` tracked separately) |
| **Message Broker** | Docker `rabbitmq:3-management-alpine` (`amqp://`) | CloudAMQP Little Lemur in `us-east-1` (`amqps://`, durable queue `file_processing`) |
| **Backend Compute** | Local Bun watch or Docker Compose | Fly.io `iad`: `health-vitals-api` (`shared-cpu-1x`, 512 MB, auto-stop/start, `/health/live` 30s, `SIGTERM` 15s) & `health-vitals-worker` (`shared-cpu-1x`, 512 MB, `[[restart]] policy = "always"`, `SIGTERM` 60s) |
| **Frontend Hosting** | Vite dev server (`:5173`) or MSW `dev:mock` | Vercel CDN (`apps/web/vercel.json`) |
| **Email & LLM** | Mock / Nodemailer + Mock / Ollama / Gemini | Resend (`noreply@binderlex.com`) + Google Gemini AI Studio (`gemini-3.5-flash-lite`) |
| **Image Registry** | Local Docker daemon | Fly.io internal registry (`registry.fly.io`); Docker Hub optional mirror only |
