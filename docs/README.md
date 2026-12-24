# Health Vitals Documentation

This directory is the central documentation hub for **Health Vitals**, organized into layers so every document stays anchored to a single source of truth in code or infrastructure manifests.

## Documentation Layers

| Layer | Location | Standard / Source of Truth | Status |
| :--- | :--- | :--- | :--- |
| **HTTP API Contracts** | [`docs/api/`](./api/README.md) & live `/docs`, `/openapi.json` | OpenAPI 3.0.3 generated from [`packages/contracts`](../packages/contracts/) Zod v4 schemas ([`openapi.ts`](../apps/api/src/docs/openapi.ts)) | Active |
| **Async Messaging Contracts** | Live `/asyncapi.json` ([`apps/api/src/docs/asyncapi.ts`](../apps/api/src/docs/asyncapi.ts)) | AsyncAPI 3.0.0 generated from [`packages/contracts`](../packages/contracts/) Zod v4 schemas for RabbitMQ `file_processing` queue | Active |
| **System Architecture & Capacity** | [`docs/architecture/`](./architecture/README.md) | Production & Local Mermaid diagrams, workspace boundaries, provider inventory, and Breakscale/k6 capacity benchmarks | Active |
| **Architecture Decision Records** | [`docs/adr/`](./adr/README.md) | Immutable numbered ADRs (`NNNN-*.md`) recording key contract, migration, auth, and load-test trade-offs | Active |
| **Design System & Frontend** | [`docs/design-system/`](./design-system/README.md) | Tailwind CSS 4 `@theme` Clinical Teal tokens ([`index.css`](../apps/web/src/index.css)), Recharts conventions, `pt-BR`/`en-US` i18n, and MSW mocks | Active |
| **Deployment & Infra Configs** | [`infra/README.md`](../infra/README.md) & [`infra/dns/README.md`](../infra/dns/README.md) | [`neon.ts`](../neon.ts), `infra/fly/*.toml`, [`apps/web/vercel.json`](../apps/web/vercel.json), [`infra/production.env.example`](../infra/production.env.example) | Active |
| **Operational Runbooks** | [`docs/operations/`](./operations/README.md) | Immutable SHA rollback, stuck worker lease & failed extraction recovery, Neon PITR restore, and secret rotation | Active |

## Quick Navigation

- **Understand the system:** Start with [`docs/architecture/README.md`](./architecture/README.md) → [Deployment Topology](./architecture/deployment.md) → [Apps, Packages & Processing Flow](./architecture/containers.md).
- **Review architectural rationale:** Browse [`docs/adr/README.md`](./adr/README.md) and [Dependencies & Testing](./architecture/dependencies-and-testing.md).
- **Inspect managed providers & capacity:** Read the [Infrastructure Inventory](./architecture/infrastructure.md) and [Capacity Modeling & Load Testing](./architecture/load-testing.md).
- **Integrate with HTTP & Async Contracts:** Read [`docs/api/README.md`](./api/README.md) (`/docs`, `/openapi.json`) and fetch `/asyncapi.json`.
- **Work on the Web UI:** Follow [`docs/design-system/README.md`](./design-system/README.md).
- **Respond to incidents or roll back:** Follow [`docs/operations/README.md`](./operations/README.md).
- **AI Agent Guidelines:** See root [`AGENTS.md`](../AGENTS.md).
