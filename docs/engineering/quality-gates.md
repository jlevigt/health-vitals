# Code Quality & CI/CD Quality Gates

Concise reference of all quality gates currently active in **Health Vitals**. For an interactive, print-friendly visual overview, open **[`quality-gates-summary.html`](./quality-gates-summary.html)**.

## Active Quality Gates

| Stage | Gate | Command / Trigger | Source of Truth |
| :--- | :--- | :--- | :--- |
| **Pre-Commit** | Secret file blocker (`.env*`, `.neon`) | Automatic on `git commit` | [`.githooks/pre-commit`](../../.githooks/pre-commit) |
| **Pre-Commit** | Staged diff secret-prefix scan (`re_`, `AIza`, `ghp_`, `github_pat_`, `napi_`) | Automatic on `git commit` | [`.githooks/pre-commit`](../../.githooks/pre-commit) |
| **Pre-Commit** | Staged Biome lint & format | `bunx biome check --staged` | [`.githooks/pre-commit`](../../.githooks/pre-commit) |
| **Commit Message** | Conventional Commits validation | Automatic on `git commit` | [`.githooks/commit-msg`](../../.githooks/commit-msg) |
| **Local & PR CI (`quality`)** | Biome lint, architecture check, OpenTofu/infra parity, strict `tsc`, fast zero-infra tests | `bun run lint && bun run arch:check && bun run infra:check && bun run typecheck && bun run test` | [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) |
| **PR & Push CI (`integration`)** | Forward-only DB migrations + synthetic-fixture integration suite (Postgres + RabbitMQ) | `bun run migration:run && bun run test:integration` | [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) |
| **PR & Push CI (`build`)** | 4 Docker image builds (GHA cached) + canary `.env.production` & test-artifact leak check | `ci.yml` `build` job | [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), [`.dockerignore`](../../.dockerignore) |
| **Manual QA Eval** | Real Gemini accuracy evals using `GEMINI_API_KEY` in GitHub `qa` Environment | `workflow_dispatch` / `bun run test:eval` | [`.github/workflows/llm-eval.yml`](../../.github/workflows/llm-eval.yml) |
| **Production CD** | 40-char SHA-pinned actions, `origin/main` ancestry check, serialized concurrency, immutable SHA tags, direct-endpoint migrations, `--ha=false`, Worker-before-API, `/health` + SHA check, `rollback_sha` | `workflow_run` on green `CI` (`main`) | [`.github/workflows/deploy-production.yml`](../../.github/workflows/deploy-production.yml) |
| **PR & Agent Governance** | `N / N+1` backward-compatibility checklist, issue task scope, agent guardrails | PR review | [`.github/pull_request_template.md`](../../.github/pull_request_template.md), [`AGENTS.md`](../../AGENTS.md), `.agents/skills/` |

## Notes on Existing CI Behavior

- [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs three sequential jobs on every push and PR to `main`: **`quality`** (zero containers) → **`integration`** (`postgres:17-alpine` + `rabbitmq:3-management-alpine`, synthetic fixtures) → **`build`** (4 Docker images with GHA layer cache + secret/test-artifact leak check).
- [`.github/workflows/llm-eval.yml`](../../.github/workflows/llm-eval.yml) runs strictly via manual `workflow_dispatch` in the `qa` Environment using `GEMINI_API_KEY` (`health-vitals-qa`) to protect free-tier quotas and production keys.
- Install local Git hooks once per clone via `bash scripts/setup-hooks.sh`.
- See [`quality-gates-summary.html`](./quality-gates-summary.html) for the complete stage-by-stage breakdown and an informational list of observed optional improvements.
