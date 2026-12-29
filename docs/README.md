# Health Vitals Documentation

Central documentation hub for **Health Vitals**, organized by audience and concern so every document stays anchored to a single source of truth in code or infrastructure manifests.

## Documentation Layers

| Layer | Location | Focus & Source of Truth |
| :--- | :--- | :--- |
| **Architecture** | [`docs/architecture/`](./architecture/README.md) | Production & local Mermaid topologies, monorepo boundaries, 10-provider inventory, and tech stack rationale |
| **Contracts (HTTP & Async)** | [`docs/contracts/`](./contracts/README.md) | Zod v4-generated OpenAPI 3.0.3 (`/docs`, `/openapi.json`) and AsyncAPI 3.0.0 (`/asyncapi.json`) |
| **Engineering & Quality** | [`docs/engineering/`](./engineering/README.md) | Test organization standard, active quality gates ([Markdown](./engineering/quality-gates.md) & [HTML summary](./engineering/quality-gates-summary.html)), and Breakscale/k6 capacity modeling |
| **Design System & Web** | [`docs/design-system/`](./design-system/README.md) | Tailwind CSS 4 `@theme` Clinical Teal tokens, Recharts conventions, `pt-BR`/`en-US` i18n, and MSW mocks |
| **Operations & Runbooks** | [`docs/operations/`](./operations/README.md) | Immutable SHA rollback, stuck worker lease recovery, Neon PITR, secret rotation, and OpenTofu drift checks |
| **Architecture Decisions** | [`docs/adr/`](./adr/README.md) | Immutable numbered ADRs (`0001`–`0006`) recording contract, migration, auth, load-test, IaC, and testing decisions |
| **Infrastructure & IaC** | [`infra/README.md`](../infra/README.md) & [`infra/tofu/`](../infra/tofu/README.md) | OpenTofu stacks (`foundation`, `platform`), [`neon.ts`](../neon.ts), `infra/fly/*.toml`, [`apps/web/vercel.json`](../apps/web/vercel.json), [`infra/dns/README.md`](../infra/dns/README.md) |

## Quick Navigation by Role

- **New contributor / understand the system:** [`CONTRIBUTING.md`](../CONTRIBUTING.md) → [`architecture/README.md`](./architecture/README.md) → [System Topology](./architecture/system-topology.md) → [Monorepo & Flows](./architecture/monorepo-and-flows.md).
- **Building features or changing DTOs:** [`contracts/README.md`](./contracts/README.md) → [HTTP API](./contracts/http-api.md) / [Async Messaging](./contracts/async-messaging.md).
- **Writing or running tests:** [Testing Strategy & Organization Standard](./engineering/testing-strategy.md).
- **Reviewing quality gates:** [Quality Gates Reference](./engineering/quality-gates.md) or open [`quality-gates-summary.html`](./engineering/quality-gates-summary.html) in a browser.
- **Working on the web UI:** [`design-system/README.md`](./design-system/README.md).
- **Operating production / IaC / incidents:** [`operations/README.md`](./operations/README.md), [`infra/tofu/README.md`](../infra/tofu/README.md), and [Capacity & Load Testing](./engineering/capacity-and-load-testing.md).
- **AI Agent Guidelines:** Root [`AGENTS.md`](../AGENTS.md).
