# HTTP API Documentation (OpenAPI 3.0.3)

Health Vitals exposes an OpenAPI 3.0.3 contract generated directly from [`@health-vitals/contracts`](../../packages/contracts/) Zod v4 schemas via `z.toJSONSchema(..., { target: "openapi-3.0" })`. There is no static `openapi.yaml` file to maintain separately.

## Endpoints

All domain endpoints are canonically served under the `/v1` prefix (`/v1/auth/*`, `/v1/files/*`, `/v1/reports/*`, `/v1/dashboard/*`). Operational and contract endpoints remain unversioned at root:

| URI | Purpose | Consumer |
| :--- | :--- | :--- |
| `/health` | Deep readiness probe (DB, storage, queue) | Orchestrators, ops checks |
| `/health/live` | Fast process liveness probe | Fly.io HTTP routing checks |
| `/docs` | Interactive **Swagger UI** | Humans exploring or testing endpoints |
| `/openapi.json` | Canonical **OpenAPI 3.0.3 JSON** document | Code generators, SDK tools, API clients, contract tests |
| `/asyncapi.json` | Canonical **AsyncAPI** document | Queue consumers, contract tests |

### Legacy Unversioned Aliases

During the backward-compatible rollout, unversioned domain routes (`/auth/*`, `/files/*`, `/reports/*`, `/dashboard/*`) remain temporarily mounted as aliases to `/v1/*` and return deprecation headers:

- `Deprecation: true`
- `Link: </v1/...>; rel="successor-version"`

Both `/v1/auth/*` and legacy `/auth/*` share the same per-IP rate-limit buckets. New integrations must target `/v1/*`.

### Base URLs

- **Production (Fly.io):** `https://api.binderlex.com/docs` and `https://api.binderlex.com/openapi.json`
- **Local Development:** `http://localhost:3000/docs` and `http://localhost:3000/openapi.json`

## Single Source of Truth Workflow

1. Define or update request/response schemas in [`packages/contracts/src/`](../../packages/contracts/src/).
2. Register or update endpoint metadata in [`apps/api/src/docs/openapi.ts`](../../apps/api/src/docs/openapi.ts).
3. Verify contract coverage and schema fidelity with:
   ```bash
   bun test apps/api/src/docs/openapi.test.ts
   ```

Swagger UI is bundled locally via `swagger-ui-express` and fetches `/openapi.json` dynamically so it works identically offline in local development and in production.

## Authentication Schemes

- **`bearerAuth` (JWT Access Token):** Returned by `POST /v1/auth/login` and `POST /v1/auth/refresh` (15-minute TTL). Pass as `Authorization: Bearer <token>` on protected routes (`/v1/auth/password/change`, `/v1/files/*`, `/v1/reports/*`, `/v1/dashboard/*`).
- **`refreshCookie` (Session Refresh Token):** Set as an `HttpOnly`, `SameSite=Strict` cookie named `refreshToken` scoped to `/v1/auth` (7-day TTL) and rotated on `POST /v1/auth/refresh`.

## Consuming `/openapi.json` with External Tooling

```bash
# Fetch the canonical OpenAPI document locally
curl -s http://localhost:3000/openapi.json | jq '.paths | keys'
```

Import `/openapi.json` directly into Postman, Insomnia, Bruno, Hoppscotch, or OpenAPI TypeScript/SDK generators without interacting with Swagger UI.
