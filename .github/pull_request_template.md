## 🚀 Context
*Fixes # [Issue Number]*

**Description:**
[A brief summary of the changes and the rationale behind them.]

## 🛠 Implementation Details
- [Key change 1]
- [Key change 2]

## ⚠️ Risk & Operational Safety
- **Migration Required:** [Yes/No]
- **Breaking Change:** [Yes/No]
- **Downtime Expected:** [None/Minimal/Required]

## 🔄 Mixed-Version Backward Compatibility (N / N+1)
- [ ] **Database Schema:** Any schema changes are forward-only expand-and-contract (safe for currently running vN API and Worker; no destructive drops/renames in the same release).
- [ ] **RabbitMQ Payloads:** Any new `file_processing` fields are optional with defaults; consumer parsing safely ignores unknown fields during rollout or rollback.
- [ ] **Shared DB Tables:** New columns/enum values written by Worker vN+1 do not break API vN reads, and API vN+1 handles `NULL`/default historical rows.
- [ ] **API / Web SPA:** API changes remain backward-compatible with the currently deployed Vercel SPA during deploy overlap.

## ✅ Checklist
- [ ] Passes CI (Tests, Linting, Types, Infra Check)
- [ ] Includes Unit/Integration Tests
- [ ] Database Migrations are forward-only with no manual `BEGIN;`/`COMMIT;` (if applicable)
- [ ] Documentation / OpenAPI specs updated (if applicable)
- [ ] Observability: Structured logging/telemetry included for core flows
