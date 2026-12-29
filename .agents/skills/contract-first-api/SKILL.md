---
name: contract-first-api
description: >-
  Guides contract-first changes across @health-vitals/contracts Zod schemas, Express REST
  endpoints, RabbitMQ job payloads, OpenAPI (/openapi.json), AsyncAPI (/asyncapi.json),
  and MSW mocks. Use whenever adding or modifying DTOs, HTTP routes, or queue messages.
---

# Contract-First API & Messaging Workflow

Follow this sequence whenever introducing or modifying HTTP endpoints, DTOs, or asynchronous RabbitMQ job payloads.

## 1. Author Schemas First (`packages/contracts`)

1. Define or update Zod v4 schemas and inferred TypeScript DTO types in `packages/contracts/src/` and re-export them from `packages/contracts/src/index.ts`.
2. Keep `packages/contracts` purely declarative (zero internal workspace dependencies and zero runtime I/O).
3. **Rollout Safety (`N / N+1`):** Make new request/queue fields optional or defaulted first so rolling deployments between `apps/api`, `apps/worker`, and `apps/web` never fail validation mid-rollout.

## 2. Implement Backend Handlers (`apps/api` / `apps/worker`)

1. **HTTP Endpoints (`apps/api/src/features/<domain>/<use-case>/`):**
   - Validate `req.body`, `req.query`, and `req.params` with `@health-vitals/contracts` schemas inside `controller.ts`.
   - Keep business logic inside `service.ts` using injected `@health-vitals/platform` interfaces (`Database`, `StorageClient`, `QueueConnection`, `MailProvider`, `Logger`) from `src/container.ts`.
   - Throw `AppError` subclasses for domain/HTTP errors; let `error.middleware.ts` serialize responses.
2. **Queue Consumers (`apps/worker/src/consumers/`):**
   - Validate incoming messages with `FileProcessJobPayloadSchema` (default strip mode tolerates unknown `vN+1` fields; nack malformed payloads without requeue).

## 3. Synchronize OpenAPI & AsyncAPI Specs (`apps/api/src/docs/`)

1. **HTTP Changes:** Register or update route schemas, status codes, auth security schemes, and examples in `apps/api/src/docs/openapi.ts` and add assertions in `apps/api/src/docs/openapi.test.ts`.
2. **Queue Changes:** Update channel/message schemas or examples in `apps/api/src/docs/asyncapi.ts` and verify in `apps/api/src/docs/asyncapi.test.ts`.

## 4. Align Frontend Client, Locales & MSW Mocks (`apps/web`)

If the contract affects `apps/web`:
1. Import shared DTO types from `@health-vitals/contracts` into `apps/web/src/api/`.
2. Update MSW mock handlers in `apps/web/src/mocks/handlers.ts` so `bun --filter @health-vitals/web dev:mock` stays faithful to the real API.
3. Keep `apps/web/src/locales/pt-BR/` and `apps/web/src/locales/en-US/` keys and interpolation placeholders 100% synchronized.

## 5. Verify Deterministically

```bash
bun --filter @health-vitals/contracts test
bun test apps/api/src/docs apps/web/src/locales/i18n.test.ts
bun run arch:check
bun run typecheck
```
