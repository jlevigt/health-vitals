# Monorepo & Processing Flows

Health Vitals is a Bun Workspace monorepo with four runnable apps (`apps/*`, `apps/jobs/*`) and three internal shared packages (`packages/*`).

---

## 1. Workspace Package Dependencies

Internal Bun Workspace dependency matrix (enforced by `bun run arch:check`). Applications never import from one another, and all cross-workspace imports use declared package `exports` only.

| App | `platform` | `contracts` | `emails` |
| :--- | :---: | :---: | :---: |
| `apps/web` | | ✓ | |
| `apps/api` | ✓ | ✓ | ✓ |
| `apps/worker` | ✓ | ✓ | |
| `apps/jobs/migrator` | ✓ | | |

`packages/platform` depends only on `packages/contracts`. `packages/contracts` and `packages/emails` are leaf packages with zero internal `@health-vitals/*` dependencies.

---

## 2. App & Package Responsibilities

| Workspace | Role & Key Contracts |
| :--- | :--- |
| **`apps/web`** | Patient-facing SPA (`src/api/client.ts` native `fetch` wrapper, MSW `dev:mock`, synchronized `pt-BR`/`en-US` locales, clinical biomarker trend dashboards, direct presigned PUT uploads). |
| **`apps/api`** | Express 5 REST API (`auth`, `files`, `reports`, `dashboard`, `health`, `docs`). Handles Argon2id passwords + SHA-256 opaque tokens, JWT access / HttpOnly refresh cookies, OpenAPI 3.0.3 (`/openapi.json`, `/docs`), AsyncAPI 3.0.0 (`/asyncapi.json`), presigned S3 URLs, and publishing `FileProcessJobPayload`. |
| **`apps/worker`** | Idempotent RabbitMQ consumer (`prefetch = 1`). Locks `files` row (`SELECT ... FOR UPDATE`), skips non-`QUEUED` rows, maintains 180s processing leases, parses PDF text (min 50 chars), enforces `llm_requests` rate limits, invokes `LLMProvider`, persists `reports` + `observations`, and marks `SUCCEEDED` or `FAILED_*`. |
| **`apps/jobs/migrator`** | Run-once pre-deploy bootstrap. Acquires session-level `pg_advisory_lock(1769100000000)` over a direct PostgreSQL connection, verifies SHA-256 checksums of all applied migrations, wraps each pending `.sql` file individually in its own atomic `BEGIN ... COMMIT` transaction, and initializes local MinIO bucket/CORS when enabled. |
| **`packages/contracts`** | Pure declarative leaf package (zero internal workspace dependencies). Single source of truth for Zod v4 schemas, enums (`FileStatus`, `ExamExtractionModel`), DTO types, and OpenAPI/AsyncAPI schema generation. |
| **`packages/platform`** | Infrastructure adapters (`Database`, `Queue`, `StorageClient`, `MailProvider`, `LLMProvider`, `Logger`, `AppError`) and fail-fast startup environment validation (`src/config/env.ts`). |
| **`packages/emails`** | Branded React Email templates rendered by `apps/api` into HTML + plain-text fallbacks for email verification and password recovery. |

For library versions and selection rationale, see [Tech Stack & Library Rationale](./tech-stack.md).

---

## 3. Upload & Extraction Sequence

End-to-end synchronous upload and asynchronous AI extraction flow across runtime components:

```mermaid
sequenceDiagram
    actor Browser
    participant API
    participant Storage as Object Storage
    participant Queue as RabbitMQ
    participant Worker
    participant DB as PostgreSQL
    participant Gemini as Google Gemini

    Browser->>API: Request upload URL
    API->>Storage: Sign PUT URL
    API-->>Browser: Presigned URL
    Browser->>Storage: PUT PDF directly
    Browser->>API: Confirm upload
    API->>Queue: Publish job
    API-->>Browser: 200 OK (QUEUED)
    Queue->>Worker: Deliver job (prefetch 1)
    Worker->>DB: Lock row (FOR UPDATE) & set PROCESSING
    Worker->>Storage: Download PDF
    Worker->>Gemini: Extract biomarkers JSON
    Worker->>DB: Persist report, observations & SUCCEEDED
```
