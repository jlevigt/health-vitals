# ADR 0003: SHA-256 for High-Entropy Opaque Tokens & Argon2id Exclusively for Passwords

- **Status:** Accepted
- **Date:** 2026-12

## Context

Capacity modeling and Fly-capped Docker benchmarks (`256 MB` RAM + `256 MB` swap, `1` shared vCPU) revealed that hashing high-entropy 256-bit random tokens (`crypto.randomBytes(32)`) with Argon2id (`64 MiB` off-heap buffer per call) alongside user passwords caused `2x` Argon2id invocations per login/register and unnecessary Argon2id work on `/auth/refresh`, collapsing sustained auth throughput to `1.92 req/s` (`p95 = 5.61 s`).

## Decision

1. Keep **Argon2id** (`argon2`) strictly for low-entropy user passwords (`users.password_hash`), executed **outside** open PostgreSQL transactions.
2. Hash cryptographically random 256-bit opaque secrets (`sessions.token_hash`, `email_verifications.token_hash`, `password_resets.token_hash`) with deterministic **SHA-256** (`hashOpaqueToken` in [`apps/api/src/features/auth/token-hash.ts`](../../apps/api/src/features/auth/token-hash.ts)) and verify with `crypto.timingSafeEqual`.
3. Retain transparent `$argon2*` prefix detection in `verifyOpaqueToken` so pre-existing active sessions remain valid across zero-downtime rollouts.

## Consequences

- **Positive:** Fly-capped auth benchmark throughput increased `10.8x` (`1.92 -> 20.75 req/s`) and `/auth/refresh` `p95` dropped from `4,763 ms` to `10.3 ms` ([`docs/engineering/capacity-and-load-testing.md`](../engineering/capacity-and-load-testing.md#53-post-remediation-auth-benchmark-delta-issue-37)) with zero security degradation on 256-bit random tokens.
- **Trade-off:** `hashOpaqueToken` must **never** be used on user-chosen passwords or low-entropy PINs/codes.
