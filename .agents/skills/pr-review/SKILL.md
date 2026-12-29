---
name: pr-review
description: >-
  Performs an operational safety, architecture boundary, and N/N+1 backward-compatibility
  review of git diffs aligned with Health Vitals standards and .github/pull_request_template.md.
  Use when reviewing a pull request, auditing a branch diff, or verifying changes before finalizing a task.
---

# Pull Request & Operational Safety Review

Run this checklist against the current git diff (`git status`, `git diff`, or `git diff main...HEAD`) before opening or approving a PR.

## 1. Scope & Hygiene

- Verify all modified files stay within the requested task or GitHub Issue **Allowed Scope** (`.github/ISSUE_TEMPLATE/task.yml`; no drive-by refactors).
- Verify no secrets, tokens, or local artifacts (`.env*`, `.neon`, credentials, private keys) are staged or committed.
- Confirm commit messages follow Conventional Commits (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `perf`, `build`).

## 2. Deterministic Checks

Run from repository root and confirm exit code `0`:

```bash
bun run lint
bun run arch:check
bun run infra:check
bun run typecheck
bun run test:ci
```

If local PostgreSQL or RabbitMQ containers are not running, run `bun run test` (fast zero-infra unit + architecture + harness suite) and report that `bun run test:integration` was skipped.

## 3. Architectural & Code Quality Review

- **TypeScript:** Zero `any` (`noExplicitAny: "error"`); strict static typing preserved.
- **Validation:** Every new or modified HTTP route, query string, worker job payload, and LLM output validates with a Zod schema from `@health-vitals/contracts`.
- **Error Handling:** Errors throw `AppError` subclasses (`@health-vitals/platform`) and are never silently swallowed.
- **Boundaries:** Verified by `bun run arch:check` — no cross-app imports, declared package `exports` only, zero `process.env` reads outside `packages/platform/src/config/env.ts`, and no direct `pg`/`amqplib` imports in feature services or job consumers.
- **Worker Idempotency (if `apps/worker` changed):** Preserves `SELECT ... FOR UPDATE` locking, 180s lease fencing, and atomic `QUEUED -> PROCESSING` transitions.
- **Contract Specs (if HTTP routes or queue payloads changed):** `apps/api/src/docs/openapi.ts` (`openapi.test.ts`) and `apps/api/src/docs/asyncapi.ts` (`asyncapi.test.ts`) remain synchronized.
- **Frontend (if `apps/web` changed):** Uses `src/api/client.ts` (`fetch`, no `axios`), semantic `@theme` tokens (`src/index.css`), synchronized `pt-BR`/`en-US` locales (`i18n.test.ts`), and updated MSW mocks (`src/mocks/handlers.ts`).
- **Observability:** Core flows emit structured Pino JSON logs to `stdout` without leaking secrets or PII.

## 4. Mixed-Version Backward Compatibility (`N / N+1`)

- **Database Schema:** Activate `migration-architect` for any `database/migrations/` or `apps/jobs/migrator/` changes. Ensure immutable checksums, no top-level `BEGIN;`/`COMMIT;`, and forward-only expand-and-contract DDL safe for running `vN` API and Worker.
- **RabbitMQ Payloads:** New `file_processing` payload fields are optional with safe defaults; consumers tolerate unknown additive fields during rolling deploys or rollbacks.
- **Shared DB Tables:** Columns/values written by Worker `vN+1` do not break API `vN` reads, and API `vN+1` safely handles historical `NULL`/default rows.
- **API / Web SPA:** REST responses remain backward-compatible with the currently deployed Vercel SPA during rollout overlap.

## 5. Report Format

Group findings by severity (**Blocker**, **Warning**, **Suggestion**), list verification commands executed with pass/fail status, and draft the `.github/pull_request_template.md` **Risk & Operational Safety** summary (`Migration Required`, `Breaking Change`, `Downtime Expected`).
