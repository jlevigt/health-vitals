# ADR 0001: Code-Generated OpenAPI 3.0.3 & AsyncAPI 3.0.0 from Zod v4 Schemas

- **Status:** Accepted
- **Date:** 2026-12

## Context

Maintaining hand-written `openapi.yaml` and `asyncapi.yaml` files alongside TypeScript DTOs and runtime validators leads to inevitable schema drift across `apps/api`, `apps/worker`, and `apps/web`.

## Decision

Use [`@health-vitals/contracts`](../../packages/contracts/) (a zero-dependency Zod v4 leaf package) as the single source of truth for:
1. Runtime request, response, and AMQP payload validation.
2. Static TypeScript DTO inference (`z.infer<typeof Schema>`).
3. Dynamic **OpenAPI 3.0.3** generation via `z.toJSONSchema(schema, { target: "openapi-3.0" })` in [`apps/api/src/docs/openapi.ts`](../../apps/api/src/docs/openapi.ts) (served at `/openapi.json` and `/docs`).
4. Dynamic **AsyncAPI 3.0.0** generation via `z.toJSONSchema(schema, { target: "draft-07", io: "input" })` in [`apps/api/src/docs/asyncapi.ts`](../../apps/api/src/docs/asyncapi.ts) (served at `/asyncapi.json`).

## Consequences

- **Positive:** Zero static YAML drift; `openapi.test.ts` and `asyncapi.test.ts` verify schema fidelity in CI on every commit. Using `io: "input"` for AsyncAPI documents additive optional fields accurately for `N / N+1` rolling deployments.
- **Trade-off:** Endpoint route metadata (`paths`, status codes, examples) must be registered in `openapi.ts` whenever new Express routes are added (guided by `.agents/skills/contract-first-api/SKILL.md`).
