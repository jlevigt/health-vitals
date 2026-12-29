import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const errors: string[] = [];

function check(condition: boolean, message: string): void {
  if (!condition) {
    errors.push(message);
  }
}

function readRepoFile(relPath: string): string {
  const fullPath = path.join(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing required infrastructure file: ${relPath}`);
    return "";
  }
  return fs.readFileSync(fullPath, "utf-8");
}

function extractEnvKeys(content: string): Set<string> {
  return new Set(extractEnvKeyList(content));
}

function extractEnvKeyList(content: string): string[] {
  const keys: string[] = [];
  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex > 0) {
      keys.push(line.slice(0, eqIndex).trim());
    }
  }
  return keys;
}

function isAlphabeticallySorted(keys: string[]): boolean {
  for (let i = 1; i < keys.length; i++) {
    if (keys[i - 1].localeCompare(keys[i]) > 0) {
      return false;
    }
  }
  return true;
}

// 1. Verify required repo-tracked infrastructure files exist
const requiredFiles = [
  "neon.ts",
  "apps/web/vercel.json",
  "infra/README.md",
  "infra/production.env.example",
  "infra/dns/README.md",
  "infra/fly/api.toml",
  "infra/fly/worker.toml",
  "infra/fly/deploy.sh",
  "infra/tofu/README.md",
  "infra/tofu/stacks/foundation/main.tf",
  "infra/tofu/stacks/platform/main.tf",
  "infra/tofu/modules/cloudflare-dns/main.tf",
  "infra/tofu/modules/neon/main.tf",
  "infra/tofu/modules/cloudamqp/main.tf",
  "infra/tofu/modules/vercel/main.tf",
  "infra/tofu/modules/github/main.tf",
  ".github/workflows/ci.yml",
  ".github/workflows/deploy-production.yml",
  ".github/workflows/llm-eval.yml",
  ".dockerignore",
];

const contents = new Map<string, string>();
for (const file of requiredFiles) {
  contents.set(file, readRepoFile(file));
}

// 2. Verify Neon bucket name parity across neon.ts, Fly configs, production.env.example, and platform storage
const expectedBucket = "lab-reports";
const neonTs = contents.get("neon.ts") ?? "";
const apiToml = contents.get("infra/fly/api.toml") ?? "";
const workerToml = contents.get("infra/fly/worker.toml") ?? "";
const prodEnvContent = contents.get("infra/production.env.example") ?? "";

check(
  neonTs.includes(`"${expectedBucket}"`) || neonTs.includes(`${expectedBucket}:`),
  `neon.ts must declare bucket "${expectedBucket}"`,
);
check(
  apiToml.includes(`STORAGE_BUCKET = "${expectedBucket}"`),
  `infra/fly/api.toml must set STORAGE_BUCKET = "${expectedBucket}"`,
);
check(
  workerToml.includes(`STORAGE_BUCKET = "${expectedBucket}"`),
  `infra/fly/worker.toml must set STORAGE_BUCKET = "${expectedBucket}"`,
);
check(
  prodEnvContent.includes(`STORAGE_BUCKET=${expectedBucket}`),
  `infra/production.env.example must set STORAGE_BUCKET=${expectedBucket}`,
);

// 3. Verify Fly API & Worker health checks, signals, timeouts, and restart policy
check(
  apiToml.includes('path = "/health/live"'),
  'infra/fly/api.toml must check path = "/health/live"',
);
check(apiToml.includes("internal_port = 3000"), "infra/fly/api.toml must set internal_port = 3000");
check(
  apiToml.includes('kill_signal = "SIGTERM"') && apiToml.includes("kill_timeout"),
  'infra/fly/api.toml must configure kill_signal = "SIGTERM" and kill_timeout',
);
check(
  workerToml.includes('kill_signal = "SIGTERM"') &&
    workerToml.includes("kill_timeout") &&
    workerToml.includes('policy = "always"'),
  'infra/fly/worker.toml must configure kill_signal = "SIGTERM", kill_timeout, and [[restart]] policy = "always"',
);

// 4. Verify Vercel JSON is valid, configures SPA rewrites, and sets security headers
const vercelRaw = contents.get("apps/web/vercel.json") ?? "";
if (vercelRaw) {
  try {
    const parsed = JSON.parse(vercelRaw) as {
      rewrites?: unknown[];
      headers?: Array<{
        source?: string;
        headers?: Array<{ key?: string; value?: string }>;
      }>;
    };
    check(
      Array.isArray(parsed.rewrites) && parsed.rewrites.length > 0,
      "apps/web/vercel.json must define SPA rewrites",
    );
    const rootHeaderRule = parsed.headers?.find((entry) => entry.source === "/(.*)");
    const headerKeys = new Set(
      (rootHeaderRule?.headers ?? []).map((header) => header.key?.toLowerCase()),
    );
    for (const requiredHeader of [
      "content-security-policy",
      "x-content-type-options",
      "x-frame-options",
      "referrer-policy",
    ]) {
      check(
        headerKeys.has(requiredHeader),
        `apps/web/vercel.json must configure ${requiredHeader} header on /(.*)`,
      );
    }
  } catch (err) {
    errors.push(`apps/web/vercel.json is invalid JSON: ${String(err)}`);
  }
}

// 5. Verify production.env.example covers all core production env keys from packages/platform/src/config/env.ts
const prodEnvKeys = extractEnvKeys(prodEnvContent);
const requiredProdKeys = [
  "NODE_ENV",
  "PORT",
  "DATABASE_URL",
  "STORAGE_ENDPOINT",
  "STORAGE_REGION",
  "STORAGE_ACCESS_KEY",
  "STORAGE_SECRET_KEY",
  "STORAGE_BUCKET",
  "RABBITMQ_URL",
  "WEB_URL",
  "SECRET_JWT_KEY",
  "MAIL_PROVIDER",
  "MAIL_FROM",
  "RESEND_API_KEY",
  "LLM_PROVIDER",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "VITE_API_URL",
];

for (const key of requiredProdKeys) {
  check(
    prodEnvKeys.has(key),
    `infra/production.env.example is missing required production key: ${key}`,
  );
}

// 6. Verify env.ts schema still defines the backend keys referenced in production.env.example
//    and enforces segregated API / Worker / Migrator schemas + alphabetical env templates
const envTs = readRepoFile("packages/platform/src/config/env.ts");
for (const key of requiredProdKeys.filter((k) => k !== "VITE_API_URL")) {
  check(
    envTs.includes(`${key}:`),
    `packages/platform/src/config/env.ts does not define key "${key}"`,
  );
}
check(
  envTs.includes("export function parseApiEnv") &&
    envTs.includes("export function parseWorkerEnv") &&
    envTs.includes("export function parseMigratorEnv"),
  "packages/platform/src/config/env.ts must export segregated parseApiEnv, parseWorkerEnv, and parseMigratorEnv",
);
check(
  !apiToml.includes("LLM_PROVIDER") && !apiToml.includes("GEMINI_MODEL"),
  "infra/fly/api.toml must not declare worker-only LLM env vars (LLM_PROVIDER, GEMINI_MODEL)",
);

const deploySh = contents.get("infra/fly/deploy.sh") ?? "";
const apiSecretsBlock =
  deploySh
    .split("fly secrets set --app health-vitals-api")[1]
    ?.split("fly secrets set --app health-vitals-worker")[0] ?? "";
const workerSecretsBlock =
  deploySh.split("fly secrets set --app health-vitals-worker")[1]?.split("fi")[0] ?? "";
check(
  apiSecretsBlock.includes("RESEND_API_KEY") &&
    apiSecretsBlock.includes("SECRET_JWT_KEY") &&
    !apiSecretsBlock.includes("GEMINI_API_KEY"),
  "infra/fly/deploy.sh must sync RESEND_API_KEY and SECRET_JWT_KEY (and not GEMINI_API_KEY) to health-vitals-api",
);
check(
  workerSecretsBlock.includes("GEMINI_API_KEY") &&
    !workerSecretsBlock.includes("RESEND_API_KEY") &&
    !workerSecretsBlock.includes("SECRET_JWT_KEY"),
  "infra/fly/deploy.sh must sync GEMINI_API_KEY (and not RESEND_API_KEY or SECRET_JWT_KEY) to health-vitals-worker",
);

const devEnvExample = readRepoFile(".env.example");
check(
  isAlphabeticallySorted(extractEnvKeyList(prodEnvContent)),
  "infra/production.env.example keys must be sorted alphabetically",
);
check(
  isAlphabeticallySorted(extractEnvKeyList(devEnvExample)),
  ".env.example keys must be sorted alphabetically",
);

// 7. Verify .dockerignore excludes .env.* secrets
const dockerignore = contents.get(".dockerignore") ?? "";
check(
  dockerignore.split("\n").some((line) => line.trim() === ".env.*"),
  ".dockerignore must exclude .env.* so local .env.production secrets are never copied into images",
);

// 8. Verify CI remains independent of production credentials
const ciYml = contents.get(".github/workflows/ci.yml") ?? "";
check(
  !ciYml.includes("FLY_API_TOKEN") &&
    !ciYml.includes("DATABASE_URL_DIRECT") &&
    !ciYml.includes("GEMINI_API_KEY"),
  ".github/workflows/ci.yml must not reference production secrets (FLY_API_TOKEN, DATABASE_URL_DIRECT, GEMINI_API_KEY)",
);

// 8b. Verify LLM QA eval workflow is manual-only and uses the qa environment's GEMINI_API_KEY
const evalYml = contents.get(".github/workflows/llm-eval.yml") ?? "";
check(
  evalYml.includes("workflow_dispatch:") &&
    !evalYml.includes("push:") &&
    !evalYml.includes("pull_request:"),
  ".github/workflows/llm-eval.yml must trigger only on workflow_dispatch",
);
check(
  evalYml.includes("environment: qa") &&
    evalYml.includes("secrets.GEMINI_API_KEY") &&
    !evalYml.includes("GEMINI_API_KEY_QA"),
  ".github/workflows/llm-eval.yml must run in environment: qa using secrets.GEMINI_API_KEY",
);

// 9. Verify deploy-production.yml security, ordering, and cost guardrails
const cdYml = contents.get(".github/workflows/deploy-production.yml") ?? "";
check(
  cdYml.includes("cancel-in-progress: false"),
  ".github/workflows/deploy-production.yml must serialize deployments with cancel-in-progress: false",
);
check(
  cdYml.includes("--ha=false"),
  ".github/workflows/deploy-production.yml must enforce --ha=false to preserve single-Machine cost bounds",
);
check(
  cdYml.includes("github.event.workflow_run.event == 'push'") &&
    cdYml.includes("github.event.workflow_run.head_branch == 'main'") &&
    cdYml.includes("github.event.workflow_run.head_repository.full_name == github.repository") &&
    cdYml.includes("github.event.workflow_run.conclusion == 'success'"),
  ".github/workflows/deploy-production.yml must validate workflow_run event, branch, repository, and conclusion",
);
check(
  cdYml.includes("needs: [prepare, build-and-push]") &&
    cdYml.includes("needs: [prepare, build-and-push, migrate]") &&
    cdYml.includes("needs: [prepare, deploy-worker]"),
  ".github/workflows/deploy-production.yml must enforce Build & Push -> Migrations -> Worker -> API ordering",
);
check(
  cdYml.includes("MIGRATOR_INIT_STORAGE=false") && cdYml.includes("DATABASE_URL_DIRECT"),
  ".github/workflows/deploy-production.yml must run migrations with MIGRATOR_INIT_STORAGE=false and DATABASE_URL_DIRECT",
);

const workflowsDir = path.join(rootDir, ".github/workflows");
const workflowFiles = fs.existsSync(workflowsDir)
  ? fs
      .readdirSync(workflowsDir)
      .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
      .sort()
  : [];

check(workflowFiles.length > 0, ".github/workflows must contain at least one workflow file");

for (const fileName of workflowFiles) {
  const relPath = `.github/workflows/${fileName}`;
  const workflowContent = contents.get(relPath) ?? readRepoFile(relPath);
  const usesLines = workflowContent
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("uses:"));
  for (const line of usesLines) {
    check(
      /@[0-9a-f]{40}\b/.test(line),
      `${relPath} must pin action to a 40-char commit SHA: ${line}`,
    );
  }
}

// 10. Verify OpenTofu stateful deletion protection and zero committed state/secret variable files
const neonModule = contents.get("infra/tofu/modules/neon/main.tf") ?? "";
const cloudamqpModule = contents.get("infra/tofu/modules/cloudamqp/main.tf") ?? "";
check(
  neonModule.includes("prevent_destroy = true"),
  "infra/tofu/modules/neon/main.tf must set prevent_destroy = true",
);
check(
  cloudamqpModule.includes("prevent_destroy = true"),
  "infra/tofu/modules/cloudamqp/main.tf must set prevent_destroy = true",
);

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".terraform") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

const tofuDir = path.join(rootDir, "infra/tofu");
for (const fileAbs of walkFiles(tofuDir)) {
  const fileRel = path.relative(rootDir, fileAbs).split(path.sep).join("/");
  const base = path.basename(fileAbs);
  const isState = base.endsWith(".tfstate") || base.includes(".tfstate.");
  const isSecretTfvars = base.endsWith(".tfvars") && !base.endsWith(".tfvars.example");
  const isBackendHcl = base === "backend.hcl";
  check(!isState, `Refusing committed OpenTofu state file: ${fileRel}`);
  check(!isSecretTfvars, `Refusing committed non-example tfvars file: ${fileRel}`);
  check(!isBackendHcl, `Refusing committed backend.hcl file: ${fileRel}`);
}

if (errors.length > 0) {
  process.stderr.write(`Infrastructure config check failed (${errors.length} issue(s)):\n`);
  for (const error of errors) {
    process.stderr.write(`  - ${error}\n`);
  }
  process.exit(1);
}

process.stdout.write(
  `Infrastructure config check passed (${requiredFiles.length} manifests, ${requiredProdKeys.length} prod env keys verified).\n`,
);
