# Health Vitals — OpenTofu Infrastructure as Code (`infra/tofu/`)

Declarative IaC managing the Split Managed Stack providers that were previously configured manually ("click-ops"), split into two stacks by blast radius and rate of change. See [ADR 0005](../../docs/adr/0005-opentofu-split-managed-stack-iac.md) for the architectural rationale.

## Stack & Responsibility Boundary

| Stack / Config | Tool | Managed Resources |
| :--- | :--- | :--- |
| **`stacks/foundation/`** | OpenTofu (`>= 1.8`) | Cloudflare DNS (`binderlex.com`, `www`, `api`, Resend SPF/DKIM/DMARC), Neon PostgreSQL project (`aws-us-east-1`, PG 17, `0.25–2 CU`, `300s` suspend), CloudAMQP Little Lemur (`us-east-1`) |
| **`stacks/platform/`** | OpenTofu (`>= 1.8`) | Vercel SPA project (`apps/web`, domains, `VITE_API_URL`), GitHub `production` Environment (`main`-only policy) & `main` branch protection ruleset |
| **[`neon.ts`](../../neon.ts)** *(kept)* | `@neon/config/v1` | Neon Object Storage private bucket (`lab-reports`) and 7-day preview branch TTL policy |
| **`infra/fly/*.toml`** *(kept)* | Fly.io CLI + GitHub Actions CD | `health-vitals-api` and `health-vitals-worker` compute, health checks, and immutable `<git-sha>` deployments |

> **Why keep Fly.io and `neon.ts` outside OpenTofu?**
> Fly.io machines and immutable SHA rollouts are already declaratively managed in `infra/fly/*.toml` and deployed atomically by `.github/workflows/deploy-production.yml`; running two tools against the same compute resource creates drift. Likewise, `neon.ts` is Neon's native config surface for Object Storage buckets and branch TTLs.

---

## Directory Layout

```text
infra/tofu/
├── README.md
├── modules/
│   ├── cloudflare-dns/   # Apex A, www/api CNAME, optional ACME, Resend SPF/DKIM/DMARC
│   ├── neon/             # Project, PG 17, autoscale, suspend timeout (prevent_destroy)
│   ├── cloudamqp/        # Little Lemur instance in us-east-1 (prevent_destroy)
│   ├── vercel/           # apps/web project, custom domains, VITE_API_URL
│   └── github/           # production Environment (main-only) & main ruleset
└── stacks/
    ├── foundation/       # Low-churn stateful DB, broker, and DNS
    └── platform/         # App delivery and repository governance
```

---

## Prerequisites

- **OpenTofu `>= 1.8.0`** ([opentofu.org/docs/intro/install](https://opentofu.org/docs/intro/install/))
- An encrypted S3-compatible remote state bucket (e.g., Cloudflare R2, AWS S3, or Backblaze B2) with access keys kept outside Git
- Provider API tokens stored locally via gitignored `terraform.tfvars` or `TF_VAR_*` environment variables (never commit secrets, `*.tfstate*`, or `backend.hcl`)

---

## Workflow

### 1. Configure Remote Backend & Variables (One-Time per Stack)

```bash
cd infra/tofu/stacks/foundation   # or stacks/platform
cp backend.hcl.example backend.hcl
cp terraform.tfvars.example terraform.tfvars
# Edit backend.hcl and terraform.tfvars with your private credentials and IDs
```

### 2. Initialize & Validate

```bash
tofu init -backend-config=backend.hcl
tofu fmt -check -recursive ../..
tofu validate
```

### 3. Adopt Existing Click-Ops Resources Safely

For resources already running in production:

1. Copy `imports.tf.example` to `imports.tf` and replace placeholders with real provider IDs.
2. Run `tofu plan` and confirm **zero destructive replacements** (`0 to destroy`) for stateful resources (`neon_project`, `cloudamqp_instance`).
3. Run `tofu apply` to record the mapping in remote state.
4. Remove the temporary `imports.tf` file once state matches configuration cleanly.

### 4. Routine Changes & Drift Checks

```bash
tofu plan
# Review every create/update/destroy line carefully before applying
tofu apply
```

To check for out-of-band console edits without mutating anything:

```bash
tofu plan -refresh-only
```

---

## State & Security Guardrails

- **Never commit** `*.tfstate*`, `*.tfplan`, `*.tfvars`, `backend.hcl`, or `.terraform/` (enforced in `.gitignore` and verified by `bun run infra:check`).
- **Sensitive outputs:** State files contain sensitive attributes (`connection_uri`, `amqp_url`) even when outputs are marked `sensitive = true`. Keep remote state encrypted at rest and access-restricted.
- **Deletion protection:** `infra/tofu/modules/neon/main.tf` and `infra/tofu/modules/cloudamqp/main.tf` enforce `lifecycle { prevent_destroy = true }` (verified by `bun run infra:check`).
- **Runtime secrets remain out-of-band:** Application secrets (`DATABASE_URL`, `RABBITMQ_URL`, `SECRET_JWT_KEY`, `RESEND_API_KEY`, `GEMINI_API_KEY`, `STORAGE_*`) stay encrypted directly in Fly.io Secrets and GitHub `production` Environment secrets — never in OpenTofu variables.
