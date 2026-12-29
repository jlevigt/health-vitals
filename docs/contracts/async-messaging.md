# Async Messaging Documentation (AsyncAPI 3.0.0)

Health Vitals exposes an **AsyncAPI 3.0.0** specification at `/asyncapi.json`, generated directly from [`@health-vitals/contracts`](../../packages/contracts/) Zod v4 schemas via `z.toJSONSchema(..., { target: "draft-07", io: "input" })` in [`apps/api/src/docs/asyncapi.ts`](../../apps/api/src/docs/asyncapi.ts).

## Live Specification URLs

- **Production (Fly.io):** `https://api.binderlex.com/asyncapi.json`
- **Local Development:** `http://localhost:3000/asyncapi.json`

## Queue & Topology

| Property | Value |
| :--- | :--- |
| **Protocol** | AMQP `0.9.1` (`amqps://` on CloudAMQP Little Lemur `us-east-1`, `amqp://` locally) |
| **Queue Name** | `file_processing` (`Queues.FILE_PROCESSING`) |
| **Durability** | `durable: true`, `exclusive: false`, `autoDelete: false` |
| **Publisher(s)** | `apps/api` (post-commit after `files.status = 'QUEUED'`); `apps/worker` recovery sweep (every `120s` for stale leases / orphaned `QUEUED` rows > `2m`) |
| **Consumer** | `apps/worker` (`prefetch = 1`, `SELECT ... FOR UPDATE` row lock, `180s` processing lease renewed every `60s`) |

## Job Payload Contract (`FileProcessJobPayloadSchema`)

Defined in [`packages/contracts/src/file.ts`](../../packages/contracts/src/file.ts). Messages carry **metadata only**—never raw PDF bytes or clinical biomarker values:

| Field | Type | Notes |
| :--- | :--- | :--- |
| `file_id` | `string (uuid)` | Primary key in `files` table |
| `object_key` | `string (min 1)` | Storage object path (`<userId>/<fileId>.pdf`) |
| `user_id` | `string (uuid)` | Owning user ID |
| `enqueued_at` | `string (min 1)` | Timestamp recorded when enqueued |

## Backward Compatibility (`N / N+1` Rollout Rules)

- `FileProcessJobPayloadSchema` intentionally uses Zod's default **strip** mode (never `.strict()`) so older workers safely ignore additive optional fields published by newer API versions during rolling deploys or rollbacks.
- New fields added to `file_processing` payloads **MUST** be optional or have safe defaults first.
- Verify the AsyncAPI document and schema compatibility deterministically with:
  ```bash
  bun test apps/api/src/docs/asyncapi.test.ts
  ```
