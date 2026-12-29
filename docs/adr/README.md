# Architecture Decision Records (ADRs)

Immutable log of significant architectural, security, contract, and tooling decisions in **Health Vitals**.

## Conventions

- **Naming:** `NNNN-kebab-case-title.md` (4-digit zero-padded sequential number).
- **Lifecycle:** `Accepted`, `Superseded by NNNN`, or `Deprecated`. Never rewrite historical decisions in place; add a new ADR that supersedes an outdated one.
- **Structure:** `Status`, `Context`, `Decision`, `Consequences`, and `Implementation References`.

## Index

| ADR | Title | Status |
| :--- | :--- | :--- |
| [0001](./0001-zod-generated-openapi-and-asyncapi.md) | Code-Generated OpenAPI 3.0.3 & AsyncAPI 3.0.0 from Zod v4 Schemas | Accepted |
| [0002](./0002-per-file-advisory-locked-migrations.md) | Session Advisory-Locked Per-File Forward-Only SQL Migrations | Accepted |
| [0003](./0003-sha256-opaque-tokens-and-argon2id-passwords.md) | SHA-256 for High-Entropy Opaque Tokens & Argon2id Exclusively for Passwords | Accepted |
| [0004](./0004-k6-local-load-testing.md) | Quota-Safe Local Capacity Validation with Grafana k6 & Bun Orchestration | Accepted |
| [0005](./0005-opentofu-split-managed-stack-iac.md) | OpenTofu IaC for Split Managed Stack | Accepted |
| [0006](./0006-layered-testing-synthetic-fixtures-and-gemini-qa-evals.md) | Layered Testing, Synthetic Fixtures & Separated Gemini QA Evaluations | Accepted |
