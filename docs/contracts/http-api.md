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

## Keyset / Cursor Pagination

Collection endpoints support backward-compatible cursor-based (keyset) pagination:

- `GET /v1/files` (ordered by `created_at DESC, id DESC`)
- `GET /v1/reports` (ordered by `created_at DESC, id DESC`)
- `GET /v1/reports/{id}/observations` (ordered by `COALESCE(category, '') ASC, canonical_name ASC, id ASC`)

### Query Parameters

| Parameter | Type | Default | Constraints | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `limit` | integer | `50` | `1..100` | Server fetches `limit + 1` rows to compute `has_more` |
| `cursor` | string | omitted | `1..512` chars, opaque base64url | Value returned as `next_cursor` by the previous page |

### Response Envelope

Each endpoint returns its collection key alongside pagination metadata:

- `GET /v1/files` → `{ files: FileListItem[], next_cursor: string | null, has_more: boolean }`
- `GET /v1/reports` → `{ reports: ReportDTO[], next_cursor: string | null, has_more: boolean }`
- `GET /v1/reports/{id}/observations` → `{ observations: ObservationDTO[], next_cursor: string | null, has_more: boolean }`

Malformed, truncated, or schema-invalid cursors (and out-of-range `limit` values) return `400 Bad Request` with `code: "VALIDATION_ERROR"`.

## `Idempotency-Key` Design Evaluation (Retryable Writes)

This section evaluates adding optional `Idempotency-Key` support for retryable mutating endpoints (primarily `POST /v1/files/uploads`, implemented by `RequestUploadService`, and optionally `POST /v1/files/{file_id}/upload-complete`). It is documented here as a forward-looking design; **no migration or runtime enforcement is active yet**.

### Why Evaluate It

- `POST /v1/files/uploads` creates `files` metadata rows and returns presigned S3 upload URLs. If a mobile or flaky client times out after the API commits the transaction, retrying the request allocates duplicate `CREATED` rows and burns user storage quota until the abandoned-upload cleanup sweep runs (60-minute default TTL).
- `POST /v1/files/{file_id}/upload-complete` is already naturally idempotent for state transitions beyond `CREATED`, but an explicit idempotency key eliminates ambiguity on concurrent client retries.

### Proposed Header Contract

- **Header:** `Idempotency-Key: <opaque-token>` (optional; recommended UUIDv4, 1–128 characters matching `^[A-Za-z0-9._-]+$`).
- **Scoping:** Uniquely scoped per `(user_id, method, route_template, idempotency_key)` so keys never collide across users or endpoints.
- **Request fingerprinting:** Store a SHA-256 hex digest of the canonicalized JSON request body.
  - Same key + same fingerprint + completed record → replay stored `response_status` and `response_body` with header `Idempotency-Replayed: true`.
  - Same key + different fingerprint → return `409 Conflict` (`code: "CONFLICT"`).
  - Same key + `IN_PROGRESS` record → return `409 Conflict` (client retries with jitter after a short delay) rather than holding a DB connection open across external calls.
- **Failure caching:** Do **not** persist `5xx` or transient infrastructure failures (e.g., RabbitMQ unavailable `503`); delete/abort the `IN_PROGRESS` claim so retries can proceed safely. Only cache deterministic terminal `2xx` (and optionally `413` quota) outcomes.

### Replay Window & Retention

- **Replay window:** `24 hours` for `POST /v1/files/uploads` (safely exceeds the 1-hour presigned URL TTL while bounding table growth). Note: replayed responses within 1 hour return still-valid signed URLs; for replays after URL expiry, clients should generate a new key (or a future iteration can cap replay TTL at the remaining presigned URL TTL).
- **Cleanup:** Extend the worker maintenance sweep to delete expired rows (`WHERE expires_at < now()`) in small batches using `FOR UPDATE SKIP LOCKED`.

### Future Expand-Only Migration Strategy (`idempotency_keys`)

When implemented, introduce a single forward-only, non-destructive migration under `database/migrations/` (no top-level `BEGIN;`/`COMMIT;`, safe for `N / N+1` rolling deploys):

```sql
CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  route VARCHAR(128) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMPLETED')),
  response_status SMALLINT,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, route, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at
  ON idempotency_keys (expires_at);
```

- **Rollout safety:** Making `Idempotency-Key` strictly optional ensures existing `apps/web` clients and older API instances (`N`) continue operating without change while newer instances (`N+1`) persist and replay keys whenever the header is supplied.
- **Atomicity with quota serialization:** In `RequestUploadService`, insert the `IN_PROGRESS` claim inside the same transaction after `SELECT 1 FROM users WHERE id = $1 FOR UPDATE` so concurrent retries with the same key and concurrent uploads from the same user are both strictly serialized.
