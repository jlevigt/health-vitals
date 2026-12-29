# Contracts Documentation (HTTP & Async Messaging)

Health Vitals follows a **contract-first** workflow anchored in [`@health-vitals/contracts`](../../packages/contracts/) (Zod v4 schemas). Neither OpenAPI nor AsyncAPI documents are maintained by hand—both are generated directly from code ([ADR 0001](../adr/0001-zod-generated-openapi-and-asyncapi.md)).

## Contract Layers

| Contract | Document | Live Endpoint | Generator & Tests |
| :--- | :--- | :--- | :--- |
| **HTTP REST API** | [HTTP API (OpenAPI 3.0.3)](./http-api.md) | `/docs`, `/openapi.json` | [`apps/api/src/docs/openapi.ts`](../../apps/api/src/docs/openapi.ts) · `openapi.test.ts` |
| **Async Messaging** | [Async Messaging (AsyncAPI 3.0.0)](./async-messaging.md) | `/asyncapi.json` | [`apps/api/src/docs/asyncapi.ts`](../../apps/api/src/docs/asyncapi.ts) · `asyncapi.test.ts` |

## Contract-First Change Workflow

1. Define or update Zod v4 schemas and inferred DTO types in [`packages/contracts/src/`](../../packages/contracts/src/).
2. Update backend handlers (`apps/api` / `apps/worker`) and keep new request/queue fields optional or defaulted for `N / N+1` rolling deploys.
3. Update OpenAPI or AsyncAPI metadata in [`apps/api/src/docs/`](../../apps/api/src/docs/).
4. Align `apps/web/src/api/`, `apps/web/src/mocks/handlers.ts`, and `pt-BR`/`en-US` locales if user-facing.
5. Verify deterministically (no `.env` or infrastructure required):
   ```bash
   bun --filter @health-vitals/contracts test
   bun test apps/api/src/docs apps/web/src/locales/i18n.test.ts
   ```
