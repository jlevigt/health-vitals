# Health Vitals — Architecture Overview

The canonical architecture diagrams, infrastructure inventory, API contract guide, and testing strategy live under [`docs/`](./docs/README.md).

## Documentation Map

- **[Documentation Hub](./docs/README.md)** — Overview of the API, Architecture, and Infrastructure documentation layers.
- **[Architecture Guide](./docs/architecture/README.md):**
  - [Deployment Topology](./docs/architecture/deployment.md) — Production Split Managed Stack and local Docker Compose diagrams, system boundaries, and deploy pipeline.
  - [Apps, Packages & Processing Flow](./docs/architecture/containers.md) — Monorepo dependency matrix, app/package roles, and upload-to-extraction sequence.
  - [Infrastructure Inventory](./docs/architecture/infrastructure.md) — Operational reference for Neon, CloudAMQP, Vercel, Fly.io, Resend, Google Gemini, Cloudflare, and GitHub Actions.
  - [Dependencies & Testing Strategy](./docs/architecture/dependencies-and-testing.md) — Technology rationale, test pyramid, and CI quality gates.
- **[HTTP API Documentation](./docs/api/README.md)** — Live Swagger UI (`/docs`) and Zod-generated OpenAPI 3.0.3 (`/openapi.json`).
- **[Production Deployment Runbook](./infra/README.md)** — CLI deployment steps, [`infra/production.env.example`](./infra/production.env.example), and [`infra/dns/README.md`](./infra/dns/README.md).
