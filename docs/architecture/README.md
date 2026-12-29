# Architecture Documentation

Health Vitals enables patients to upload clinical laboratory reports (PDF), automatically extract structured biomarker measurements using generative AI, and track longitudinal health trends across clinical panels (lipid panel, glucose metabolism, renal function).

## Reading Order

1. **[System Topology](./system-topology.md)** — Production Split Managed Stack and local Docker Compose (`compose.yml`) diagrams, system boundaries, local-vs-production mapping, and production deploy pipeline.
2. **[Monorepo & Processing Flows](./monorepo-and-flows.md)** — Workspace dependency matrix, app/package responsibilities, and end-to-end upload-to-extraction sequence.
3. **[Infrastructure Inventory](./infrastructure.md)** — Operational reference for each production managed provider (purpose, stored data, IaC/repo configs, failure modes, and official docs).
4. **[Tech Stack & Library Rationale](./tech-stack.md)** — Runtime, backend, platform, email, and frontend library choices grounded in workspace manifests.
