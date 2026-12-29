# 0005 — OpenTofu IaC for Split Managed Stack

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Health Vitals runs on a zero-VPS Split Managed Stack spanning Cloudflare (DNS), Neon (PostgreSQL + Object Storage), CloudAMQP (RabbitMQ), Fly.io (API + Worker compute), Vercel (web SPA), Resend (email), Google Gemini (LLM), and GitHub Actions (CI/CD).

Previously, only **Fly.io compute** (`infra/fly/*.toml` + `.github/workflows/deploy-production.yml`), **Neon buckets/branch TTL** (`neon.ts`), and **Vercel runtime rewrites** (`apps/web/vercel.json`) were declared in code. Cloudflare DNS records, Neon project/autoscaling settings, CloudAMQP instances, Vercel project/domain/env settings, and GitHub `production` environment / branch protection rules remained manual ("click-ops"), making drift hard to detect and recovery dependent on tribal knowledge.

## Decision

1. **Adopt OpenTofu (`>= 1.8.0`)** under [`infra/tofu/`](../../infra/tofu/README.md) as the declarative IaC layer for the previously click-ops providers, using open-source MPL 2.0 licensing and HCL/provider compatibility.
2. **Split state into two blast-radius stacks:**
   - `stacks/foundation/`: low-churn stateful and DNS resources (`cloudflare-dns`, `neon`, `cloudamqp`). Stateful modules enforce `lifecycle { prevent_destroy = true }`.
   - `stacks/platform/`: faster-changing app delivery and repository governance (`vercel`, `github`).
3. **Keep provider-native configs where they already work cleanly:**
   - **Fly.io compute** remains managed by `infra/fly/*.toml` and `.github/workflows/deploy-production.yml` immutable SHA deployments to avoid dual-tool contention on Machine image tags.
   - **Neon Object Storage buckets & preview branch TTL** remain managed by root `neon.ts` (`@neon/config/v1`).
4. **Remote state & secret hygiene:** Store state in an encrypted S3-compatible remote backend supplied via gitignored `backend.hcl`. Never commit `*.tfstate*`, `*.tfplan`, non-example `*.tfvars`, or `backend.hcl` (enforced by `.gitignore` and `bun run infra:check`). Runtime application secrets stay out-of-band in Fly.io Secrets and GitHub `production` Environment secrets.
5. **Safe adoption:** Provide declarative `import {}` templates (`imports.tf.example`) in each stack so existing live resources are imported without destroy-and-recreate.

## Consequences

- **Positive:** Reproducible DNS, database project, broker, Vercel project, and GitHub governance definitions; drift detection via `tofu plan -refresh-only`; low blast radius between stateful foundation and delivery platform; zero lock-in to BSL-licensed Terraform.
- **Trade-offs:** Adds remote state bucket setup and a one-time resource import step; OpenTofu CLI must be installed locally (or run via CI) to execute plans; teams must keep `infra/tofu/` aligned with `neon.ts` and `infra/dns/README.md`.

## Implementation References

- [`infra/tofu/README.md`](../../infra/tofu/README.md)
- [`infra/tofu/stacks/foundation/`](../../infra/tofu/stacks/foundation/main.tf)
- [`infra/tofu/stacks/platform/`](../../infra/tofu/stacks/platform/main.tf)
- [`scripts/check-infra-config.ts`](../../scripts/check-infra-config.ts)
- [Infrastructure Inventory](../architecture/infrastructure.md)
