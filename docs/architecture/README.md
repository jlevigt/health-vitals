# Architecture Documentation

Health Vitals enables patients to upload clinical laboratory reports (PDF), automatically extract structured biomarker measurements using generative AI, and track longitudinal health trends across clinical panels (lipid panel, glucose metabolism, renal function).

## Reading Order

1. **[Deployment Topology](./deployment.md)** — Production Split Managed Stack and local Docker Compose (`compose.yml`) diagrams, system boundaries, local-vs-production mapping, and production deploy pipeline.
2. **[Apps, Packages & Processing Flow](./containers.md)** — Monorepo dependency matrix, app/package responsibilities, and end-to-end upload-to-extraction sequence.
3. **[Infrastructure Inventory](./infrastructure.md)** — Operational reference for each production managed provider (purpose, stored data, repo configs, failure modes, and official docs).
4. **[Dependencies & Testing Strategy](./dependencies-and-testing.md)** — Library rationale, testing pyramid, LLM testing strategy, and CI quality gates.
5. **[Capacity Modeling & Load Testing](./load-testing.md)** — Breakscale discrete-event capacity simulations, Grafana k6 local benchmark suite, and post-remediation performance deltas.
