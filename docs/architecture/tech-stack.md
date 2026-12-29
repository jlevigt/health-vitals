# Tech Stack & Library Rationale

Rationale behind Health Vitals' core runtime, tooling, backend, platform, and frontend selections. For testing organization and quality gates, see [Testing Strategy](../engineering/testing-strategy.md) and [Quality Gates](../engineering/quality-gates.md).

## 1. Runtime, Tooling & Build System

| Package / Tool | Workspace Scope | Architectural Role & Rationale |
| :--- | :--- | :--- |
| **[Bun](https://bun.sh/)** (`1.3.12`, pinned in `.mise.toml`) | Root / All | Single runtime, package manager, native TypeScript executor, and built-in test runner (`bun test`). |
| **[@biomejs/biome](https://biomejs.dev/)** (`^2.4.14`) | Root Dev | Unified Rust linter and formatter replacing ESLint + Prettier with sub-second execution across the monorepo (including Tailwind v4 `tailwindDirectives`). |
| **[TypeScript](https://www.typescriptlang.org/)** (`^6.0.3`) | All Workspaces | Strict type checking (`bun run typecheck`); `noExplicitAny: "error"` enforced via Biome. |
| **[OpenTofu](https://opentofu.org/)** (`>= 1.8.0`) | `infra/tofu/` | Declarative IaC for Cloudflare DNS, Neon project/compute, CloudAMQP, Vercel, and GitHub governance ([ADR 0005](../adr/0005-opentofu-split-managed-stack-iac.md)). |

## 2. Backend, Platform & Emails

| Dependency | Location | Role & Rationale |
| :--- | :--- | :--- |
| **`express` (`^5.1.0`)** | `apps/api` | Native async error forwarding in Express 5 without manual wrapper boilerplate. |
| **`swagger-ui-express` (`^5.0.1`)** | `apps/api` | Offline-capable Swagger UI at `/docs` consuming Zod-generated `/openapi.json`. |
| **`zod` (`^4.1`–`^4.4`)** | `contracts`, `platform`, `api`, `worker`, `migrator` | Single source of truth for runtime validation, TypeScript type inference, and native OpenAPI 3.0 / AsyncAPI 3.0 JSON Schema generation (`z.toJSONSchema`). |
| **`pg` (`^8.16.3` / `^8.13.1`)** | `packages/platform`, `apps/jobs/migrator` | Pooled PostgreSQL access, row-level locking (`SELECT ... FOR UPDATE`), and session-level advisory locking (`pg_advisory_lock(1769100000000)`) over a direct connection in the migrator ([ADR 0002](../adr/0002-per-file-advisory-locked-migrations.md)). |
| **`amqplib` (`^1.0.3`)** | `packages/platform` | AMQP 0-9-1 client for durable `file_processing` queue publishing/consumption with `prefetch = 1`. |
| **`@aws-sdk/client-s3` & `s3-request-presigner`** (`^3.700.0`) | `packages/platform`, `apps/jobs/migrator` | S3-compatible client targeting MinIO locally and Neon Object Storage in production; presigned PUT URLs keep binary uploads off the API server. |
| **`@google/genai` (`^1.0.0` / `^1.30.0`)** | `packages/platform`, `apps/worker` | Google Gemini AI Studio SDK for structured clinical extraction alongside `OllamaProvider` (local) and `MockLLMProvider` (CI/tests). |
| **`argon2` (`^0.44.0`) & `jsonwebtoken` (`^9.0.2`)** | `apps/api` | Memory-hard Argon2id exclusively for user passwords, SHA-256 for high-entropy opaque tokens ([ADR 0003](../adr/0003-sha256-opaque-tokens-and-argon2id-passwords.md)), plus short-lived JWT access tokens and HttpOnly `SameSite=Strict` refresh cookies. |
| **`pino` (`^10.1`–`^10.2`) & `pino-http` (`^11.0.0`)** | `packages/platform`, `apps/api` | Low-overhead structured JSON logging to `stdout`. |
| **`pdf-parse` (`^2.4.5`)** | `apps/worker`, `apps/api` | In-memory PDF text extraction without native Poppler binaries. |
| **`resend` (`^6.8.0`), `nodemailer` (`^8.0.6`), `react-email` (`^6.11.17`)** | `packages/platform`, `packages/emails` | Branded transactional emails with swappable `MailProvider` (Resend in prod, Nodemailer/Mock locally). |

## 3. Frontend Ecosystem (`apps/web`)

| Dependency | Role & Rationale |
| :--- | :--- |
| **`react` (`^19.2.0`) + `vite` (`^8.0.10`) + `tailwindcss` (`^4.1.18`)** | Modern SPA stack with Vite native Tailwind CSS 4 plugin and fast HMR. |
| **`react-router-dom` (`^7.12.0`)** | Client routing and protected route wrappers. |
| **`recharts` (`^3.6.0`)** | Clinical biomarker trend charts with reference-range shading. |
| **`i18next` (`^27.2.10`) & `react-i18next` (`^18.0.3`)** | Synchronized multi-locale UI copy (`pt-BR` / `en-US`). |
| **`lucide-react` + `clsx` + `tailwind-merge`** | Tree-shakeable icons and safe class merging. |
| **`msw` (`^2.12.7`)** | Network-layer Mock Service Worker (`bun --filter @health-vitals/web dev:mock`) for zero-backend frontend development. |
