import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseApiEnv } from "../../packages/platform/src/config/env.ts";
import {
  createDbPool,
  createStorageClient,
  type Database,
} from "../../packages/platform/src/index.ts";
import { writeSyntheticLabReportPdf } from "./fixtures/generate-pdf.ts";
import { cleanupSeedData, type SeedManifest, seedLoadTestData } from "./seed.ts";
import { TelemetryCollector, type TelemetrySummary } from "./telemetry.ts";

type ScenarioName = "auth" | "reads" | "uploads";
type ScenarioArg = ScenarioName | "all";
type LlmMode = "mock" | "local";
type MailMode = "mock" | "smtp";

interface CliOptions {
  scenario: ScenarioArg;
  llm: LlmMode;
  mail: MailMode;
  flyLimits: boolean;
  keepData: boolean;
  port: number;
  uploadBurstRps: number;
  uploadBurstDuration: string;
}

interface K6MetricValues {
  avg?: number;
  min?: number;
  med?: number;
  max?: number;
  "p(90)"?: number;
  "p(95)"?: number;
  "p(99)"?: number;
  rate?: number;
  value?: number;
  count?: number;
  passes?: number;
  fails?: number;
}

interface K6SummaryJson {
  metrics?: Record<string, K6MetricValues & { values?: K6MetricValues }>;
}

interface DrainResult {
  uploadedCount: number;
  succeededCount: number;
  failedCount: number;
  drainDurationMs: number;
  effectiveDrainRatePerSec: number;
  timedOut: boolean;
}

interface ScenarioRunReport {
  scenario: ScenarioName;
  exitCode: number;
  durationMs: number;
  k6Metrics: Record<string, K6MetricValues>;
  telemetry: TelemetrySummary;
  drain?: DrainResult;
  apiOomKilled?: boolean;
  mailpitMessages?: number;
}

interface ManagedProcess {
  stop: () => Promise<void>;
  pid: number | null;
  containerName: string | null;
}

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LOADTESTS_DIR = path.join(ROOT_DIR, "tests/load-tests");
const RESULTS_DIR = path.join(LOADTESTS_DIR, "results");

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

function logErr(message: string): void {
  process.stderr.write(`${message}\n`);
}

function applyCliArg(opts: CliOptions, arg: string): void {
  const [key, value] = arg.split("=");
  const handlers: Record<string, () => void> = {
    "--scenario": () => {
      if (!["all", "auth", "reads", "uploads"].includes(value)) {
        throw new Error(`Invalid --scenario value: ${value}`);
      }
      opts.scenario = value as ScenarioArg;
    },
    "--llm": () => {
      if (value !== "mock" && value !== "local") {
        throw new Error(`Invalid --llm value: ${value} (expected mock or local)`);
      }
      opts.llm = value;
    },
    "--mail": () => {
      if (value !== "mock" && value !== "smtp") {
        throw new Error(`Invalid --mail value: ${value} (expected mock or smtp)`);
      }
      opts.mail = value;
    },
    "--fly-limits": () => {
      opts.flyLimits = true;
    },
    "--keep-data": () => {
      opts.keepData = true;
    },
    "--port": () => {
      opts.port = Number(value);
    },
    "--upload-rps": () => {
      opts.uploadBurstRps = Number(value);
    },
    "--upload-duration": () => {
      opts.uploadBurstDuration = value;
    },
  };
  handlers[key]?.();
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    scenario: "all",
    llm: "mock",
    mail: "mock",
    flyLimits: false,
    keepData: false,
    port: Number(process.env.LOADTEST_API_PORT || 3200),
    uploadBurstRps: Number(process.env.UPLOAD_BURST_RPS || 3),
    uploadBurstDuration: process.env.UPLOAD_BURST_DURATION || "12s",
  };
  for (const arg of argv) {
    applyCliArg(opts, arg);
  }
  return opts;
}

async function runCheckedCommand(cmd: string[], cwd = ROOT_DIR): Promise<string> {
  const proc = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`Command failed (${code}): ${cmd.join(" ")}\n${stderr || stdout}`);
  }
  return stdout.trim();
}

async function waitForUrl(url: string, timeoutMs = 25_000, expectStatus = 200): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.status === expectStatus) {
        return;
      }
    } catch {
      // Service still starting
    }
    await Bun.sleep(300);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url}`);
}

async function startMailpitContainer(runId: string): Promise<ManagedProcess> {
  const name = `hv-loadtest-mailpit-${runId}`;
  log(`[mailpit] Starting ephemeral local SMTP sink (${name}) on 127.0.0.1:1025...`);
  await runCheckedCommand([
    "docker",
    "run",
    "-d",
    "--rm",
    "--name",
    name,
    "-p",
    "127.0.0.1:1025:1025",
    "-p",
    "127.0.0.1:8025:8025",
    "axllent/mailpit:latest",
  ]);
  await waitForUrl("http://127.0.0.1:8025/api/v1/messages", 20_000);
  return {
    pid: null,
    containerName: name,
    stop: async () => {
      await Bun.spawn(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" }).exited;
    },
  };
}

async function readMailpitCount(): Promise<number | undefined> {
  try {
    const res = await fetch("http://127.0.0.1:8025/api/v1/messages", {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { total?: number; messages_count?: number };
    return body.total ?? body.messages_count;
  } catch {
    return undefined;
  }
}

async function checkDockerOomKilled(containerName: string): Promise<boolean> {
  try {
    const out = await runCheckedCommand([
      "docker",
      "inspect",
      "--format",
      "{{.State.OOMKilled}}",
      containerName,
    ]);
    return out.trim() === "true";
  } catch {
    return false;
  }
}

async function startApiService(
  opts: CliOptions,
  envMap: Record<string, string>,
  runId: string,
): Promise<ManagedProcess> {
  if (opts.flyLimits) {
    const image = "health-vitals-api:loadtest";
    const name = `hv-loadtest-api-${runId}`;
    log(`[docker] Building ${image} for Fly-capped run (256MB RAM + 256MB swap, 1 vCPU)...`);
    await runCheckedCommand(["docker", "build", "-f", "apps/api/Dockerfile", "-t", image, "."]);

    const envFlags: string[] = [];
    for (const [k, v] of Object.entries(envMap)) {
      envFlags.push("-e", `${k}=${v}`);
    }

    await runCheckedCommand([
      "docker",
      "run",
      "-d",
      "--name",
      name,
      "--network",
      "host",
      "--cpus",
      "1",
      "--memory",
      "256m",
      "--memory-swap",
      "512m",
      ...envFlags,
      image,
    ]);

    await waitForUrl(`http://127.0.0.1:${opts.port}/health`, 30_000);
    return {
      pid: null,
      containerName: name,
      stop: async () => {
        await Bun.spawn(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" })
          .exited;
      },
    };
  }

  const proc = Bun.spawn(["bun", "run", "--cwd", "apps/api", "src/server.ts"], {
    cwd: ROOT_DIR,
    env: { ...process.env, ...envMap },
    stdout: "ignore",
    stderr: "pipe",
  });
  await waitForUrl(`http://127.0.0.1:${opts.port}/health`, 20_000);
  return {
    pid: proc.pid,
    containerName: null,
    stop: async () => {
      proc.kill("SIGTERM");
      await proc.exited;
    },
  };
}

async function startWorkerService(
  opts: CliOptions,
  envMap: Record<string, string>,
  runId: string,
): Promise<ManagedProcess> {
  if (opts.flyLimits) {
    const image = "health-vitals-worker:loadtest";
    const name = `hv-loadtest-worker-${runId}`;
    log(`[docker] Building ${image} for Fly-capped run (256MB RAM + 512MB swap, 1 vCPU)...`);
    await runCheckedCommand(["docker", "build", "-f", "apps/worker/Dockerfile", "-t", image, "."]);

    const envFlags: string[] = [];
    for (const [k, v] of Object.entries(envMap)) {
      envFlags.push("-e", `${k}=${v}`);
    }

    await runCheckedCommand([
      "docker",
      "run",
      "-d",
      "--name",
      name,
      "--network",
      "host",
      "--cpus",
      "1",
      "--memory",
      "256m",
      "--memory-swap",
      "768m",
      ...envFlags,
      image,
    ]);

    await Bun.sleep(2500);
    return {
      pid: null,
      containerName: name,
      stop: async () => {
        await Bun.spawn(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" })
          .exited;
      },
    };
  }

  const proc = Bun.spawn(["bun", "run", "--cwd", "apps/worker", "src/worker.ts"], {
    cwd: ROOT_DIR,
    env: { ...process.env, ...envMap },
    stdout: "ignore",
    stderr: "pipe",
  });
  await Bun.sleep(1500);
  return {
    pid: proc.pid,
    containerName: null,
    stop: async () => {
      proc.kill("SIGTERM");
      await proc.exited;
    },
  };
}

async function runK6Script(params: {
  scriptRelPath: string;
  summaryFile: string;
  envVars: Record<string, string>;
}): Promise<number> {
  const nativeK6 = Bun.which("k6");
  const { scriptRelPath, summaryFile, envVars } = params;

  if (nativeK6) {
    const envFlags = Object.entries(envVars).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
    const proc = Bun.spawn(
      [
        nativeK6,
        "run",
        "--summary-export",
        summaryFile,
        ...envFlags,
        path.join(LOADTESTS_DIR, scriptRelPath),
      ],
      { cwd: ROOT_DIR, stdout: "inherit", stderr: "inherit" },
    );
    return proc.exited;
  }

  const uid = typeof process.getuid === "function" ? process.getuid() : 1000;
  const gid = typeof process.getgid === "function" ? process.getgid() : 1000;
  const containerSummary = `/loadtests/results/${path.basename(summaryFile)}`;
  const mappedEnv: Record<string, string> = {
    ...envVars,
    MANIFEST_PATH: "/loadtests/results/seed-manifest.json",
    PDF_PATH: "/loadtests/results/sample-lab-report.pdf",
  };
  const envFlags = Object.entries(mappedEnv).flatMap(([k, v]) => ["-e", `${k}=${v}`]);

  const proc = Bun.spawn(
    [
      "docker",
      "run",
      "--rm",
      "--network",
      "host",
      "-u",
      `${uid}:${gid}`,
      "-v",
      `${LOADTESTS_DIR}:/loadtests`,
      "grafana/k6:latest",
      "run",
      "--summary-export",
      containerSummary,
      ...envFlags,
      `/loadtests/${scriptRelPath}`,
    ],
    { cwd: ROOT_DIR, stdout: "inherit", stderr: "inherit" },
  );
  return proc.exited;
}

async function queryFileStatusCounts(
  db: Database,
  userIds: string[],
): Promise<{ counts: Record<string, number>; total: number }> {
  const res = await db.query<{ status: string; count: string }>(
    `SELECT status, COUNT(*)::text AS count
     FROM files
     WHERE user_id = ANY($1::uuid[])
     GROUP BY status`,
    [userIds],
  );
  const counts: Record<string, number> = {};
  let total = 0;
  for (const row of res.rows) {
    const c = Number.parseInt(row.count, 10);
    counts[row.status] = c;
    total += c;
  }
  return { counts, total };
}

function buildDrainResult(
  counts: Record<string, number>,
  total: number,
  drainDurationMs: number,
  timedOut: boolean,
): DrainResult {
  const succeededCount = counts.SUCCEEDED ?? 0;
  const failedCount = (counts.FAILED_RETRYABLE ?? 0) + (counts.FAILED_TERMINAL ?? 0);
  const rate =
    !timedOut && drainDurationMs > 0
      ? Math.round((succeededCount / (drainDurationMs / 1000)) * 100) / 100
      : 0;
  return {
    uploadedCount: total,
    succeededCount,
    failedCount,
    drainDurationMs,
    effectiveDrainRatePerSec: rate,
    timedOut,
  };
}

async function waitForUploadDrain(
  db: Database,
  uploadUserIds: string[],
  timeoutMs = 120_000,
): Promise<DrainResult> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { counts, total } = await queryFileStatusCounts(db, uploadUserIds);
    const inFlight = (counts.QUEUED ?? 0) + (counts.PROCESSING ?? 0);
    if (total > 0 && inFlight === 0) {
      return buildDrainResult(counts, total, Date.now() - start, false);
    }
    await Bun.sleep(500);
  }
  const { counts, total } = await queryFileStatusCounts(db, uploadUserIds);
  return buildDrainResult(counts, total, timeoutMs, true);
}

function extractMetrics(summaryPath: string): Record<string, K6MetricValues> {
  if (!fs.existsSync(summaryPath)) return {};
  const raw = JSON.parse(fs.readFileSync(summaryPath, "utf-8")) as K6SummaryJson;
  const out: Record<string, K6MetricValues> = {};
  for (const [name, entry] of Object.entries(raw.metrics ?? {})) {
    out[name] = entry.values ?? entry;
  }
  return out;
}

function formatMs(val?: number): string {
  return typeof val === "number" ? `${Math.round(val * 10) / 10}ms` : "n/a";
}

function printScenarioExtra(r: ScenarioRunReport): void {
  if (r.scenario === "auth") {
    log(
      `  Breakdown: login p95=${formatMs(r.k6Metrics.login_duration_ms?.["p(95)"])} | refresh p95=${formatMs(r.k6Metrics.refresh_duration_ms?.["p(95)"])} | register p95=${formatMs(r.k6Metrics.register_duration_ms?.["p(95)"])}`,
    );
    if (r.mailpitMessages !== undefined) {
      log(`  Mailpit:  ${r.mailpitMessages} emails delivered locally (0 Ethereal/Resend calls)`);
    }
    return;
  }
  if (r.scenario === "reads") {
    log(
      `  Endpoints (p95): dashboard=${formatMs(r.k6Metrics.dashboard_ms?.["p(95)"])} | reports=${formatMs(r.k6Metrics.reports_ms?.["p(95)"])} | observations=${formatMs(r.k6Metrics.observations_ms?.["p(95)"])} | files=${formatMs(r.k6Metrics.files_ms?.["p(95)"])}`,
    );
    return;
  }
  if (r.scenario === "uploads" && r.drain) {
    const t = r.telemetry;
    log(
      `  Worker:   peakRSS=${t.peakWorkerRssMb ?? "n/a"}MB | peakCPU=${t.peakWorkerCpuPct ?? "n/a"}% | peakQueueReady=${t.peakQueueReady ?? "n/a"} | peakUnacked=${t.peakQueueUnacked ?? "n/a"}`,
    );
    log(
      `  Pipeline: requestUpload p95=${formatMs(r.k6Metrics.request_upload_ms?.["p(95)"])} | minioPUT p95=${formatMs(r.k6Metrics.minio_put_ms?.["p(95)"])} | confirmUpload p95=${formatMs(r.k6Metrics.confirm_upload_ms?.["p(95)"])}`,
    );
    const timeoutTag = r.drain.timedOut ? " [TIMED OUT]" : "";
    log(
      `  Drain:    uploaded=${r.drain.uploadedCount} succeeded=${r.drain.succeededCount} failed=${r.drain.failedCount} | drainTime=${(r.drain.drainDurationMs / 1000).toFixed(2)}s (${r.drain.effectiveDrainRatePerSec} jobs/s)${timeoutTag}`,
    );
  }
}

function printScenarioDetails(r: ScenarioRunReport): void {
  const reqs = r.k6Metrics.http_reqs?.count ?? 0;
  const rps = r.k6Metrics.http_reqs?.rate ?? 0;
  const failRate =
    (r.k6Metrics.http_req_failed?.value ?? r.k6Metrics.http_req_failed?.rate ?? 0) * 100;
  const dur = r.k6Metrics.http_req_duration;
  const oomFlag = r.apiOomKilled ? " | OOM_KILLED=true" : "";

  log(
    `\n[${r.scenario.toUpperCase()}] exit=${r.exitCode} duration=${(r.durationMs / 1000).toFixed(1)}s`,
  );
  log(
    `  HTTP:     ${reqs} reqs (${rps.toFixed(1)} req/s) | failed=${failRate.toFixed(2)}% | p50=${formatMs(dur?.med)} p95=${formatMs(dur?.["p(95)"])} max=${formatMs(dur?.max)}`,
  );
  log(
    `  API:      peakRSS=${r.telemetry.peakApiRssMb ?? "n/a"}MB | peakSwap=${r.telemetry.peakApiSwapMb ?? "n/a"}MB | peakCPU=${r.telemetry.peakApiCpuPct ?? "n/a"}% | healthFails=${r.telemetry.apiHealthFailures}${oomFlag}`,
  );
  log(`  Postgres: peakActiveConns=${r.telemetry.peakPgActiveConns ?? "n/a"}`);
  printScenarioExtra(r);
}

function printSummaryTable(
  reports: ScenarioRunReport[],
  opts: CliOptions,
  effectiveMail: MailMode,
): void {
  log("\n======================================================================");
  log(
    `LOAD TEST SUMMARY (mode=${opts.flyLimits ? "fly-limits-docker" : "native-bun"}, llm=${opts.llm}, mail=${effectiveMail})`,
  );
  log("======================================================================");
  for (const r of reports) {
    printScenarioDetails(r);
  }
  log("\n======================================================================\n");
}

async function runScenario(params: {
  scenario: ScenarioName;
  opts: CliOptions;
  manifest: SeedManifest;
  apiUrl: string;
  db: Database;
  rabbitmqUrl: string;
  apiProc: ManagedProcess;
  workerProc: ManagedProcess | null;
  manifestPath: string;
  pdfPath: string;
}): Promise<ScenarioRunReport> {
  const {
    scenario,
    opts,
    manifest,
    apiUrl,
    db,
    rabbitmqUrl,
    apiProc,
    workerProc,
    manifestPath,
    pdfPath,
  } = params;

  const scriptMap: Record<ScenarioName, string> = {
    auth: "k6/auth-argon2.js",
    reads: "k6/read-heavy.js",
    uploads: "k6/upload-burst.js",
  };
  const summaryFile = path.join(RESULTS_DIR, `${scenario}-summary.json`);
  if (fs.existsSync(summaryFile)) {
    fs.unlinkSync(summaryFile);
  }

  const telemetry = new TelemetryCollector({
    apiUrl,
    db,
    rabbitmqUrl,
    userIds: manifest.allUserIds,
    apiPid: apiProc.pid,
    workerPid: workerProc?.pid ?? null,
    apiContainerName: apiProc.containerName,
    workerContainerName: workerProc?.containerName ?? null,
    intervalMs: 500,
  });

  log(`\n--- Running scenario: ${scenario} ---`);
  const startMs = Date.now();
  telemetry.start();

  const exitCode = await runK6Script({
    scriptRelPath: scriptMap[scenario],
    summaryFile,
    envVars: {
      API_URL: apiUrl,
      MANIFEST_PATH: manifestPath,
      PDF_PATH: pdfPath,
      UPLOAD_BURST_RPS: String(opts.uploadBurstRps),
      UPLOAD_BURST_DURATION: opts.uploadBurstDuration,
    },
  });

  let drain: DrainResult | undefined;
  if (scenario === "uploads") {
    log("[uploads] Waiting for worker & RabbitMQ queue to drain all uploaded files...");
    drain = await waitForUploadDrain(
      db,
      manifest.uploadUsers.map((u) => u.id),
      opts.llm === "local" ? 240_000 : 120_000,
    );
  }

  const telemetrySummary = await telemetry.stop();
  const durationMs = Date.now() - startMs;
  const k6Metrics = extractMetrics(summaryFile);

  const report: ScenarioRunReport = {
    scenario,
    exitCode,
    durationMs,
    k6Metrics,
    telemetry: telemetrySummary,
    ...(drain ? { drain } : {}),
  };

  if (apiProc.containerName) {
    report.apiOomKilled = await checkDockerOomKilled(apiProc.containerName);
  }
  if (scenario === "auth" && (opts.mail === "smtp" || opts.flyLimits)) {
    report.mailpitMessages = await readMailpitCount();
  }

  return report;
}

async function teardownServices(procs: Array<ManagedProcess | null>): Promise<void> {
  for (const proc of procs) {
    if (proc) {
      await proc.stop();
    }
  }
}

function buildRuntimeEnvMaps(
  baseEnv: ReturnType<typeof parseApiEnv>,
  opts: CliOptions,
  effectiveMail: MailMode,
): { apiEnvMap: Record<string, string>; workerEnvMap: Record<string, string> } {
  // Production Docker images (`--fly-limits`) omit `pino-pretty` devDependencies
  // and must run with NODE_ENV=production (using local Mailpit SMTP, never mock).
  const nodeEnv = opts.flyLimits ? "production" : "development";

  const shared: Record<string, string> = {
    APP_VERSION: "loadtest",
    DATABASE_URL: baseEnv.DATABASE_URL,
    NODE_ENV: nodeEnv,
    RABBITMQ_URL: baseEnv.RABBITMQ_URL,
    STORAGE_ACCESS_KEY: baseEnv.STORAGE_ACCESS_KEY,
    STORAGE_BUCKET: baseEnv.STORAGE_BUCKET,
    STORAGE_ENDPOINT: baseEnv.STORAGE_ENDPOINT,
    STORAGE_REGION: baseEnv.STORAGE_REGION,
    STORAGE_SECRET_KEY: baseEnv.STORAGE_SECRET_KEY,
  };

  return {
    apiEnvMap: {
      ...shared,
      MAIL_FROM: baseEnv.MAIL_FROM,
      MAIL_PROVIDER: effectiveMail === "mock" ? "mock" : "nodemailer",
      ...(effectiveMail === "smtp" ? { MAIL_HOST: "127.0.0.1", MAIL_PORT: "1025" } : {}),
      PORT: String(opts.port),
      SECRET_JWT_KEY: baseEnv.SECRET_JWT_KEY,
      WEB_URL: baseEnv.WEB_URL ?? "http://localhost:5173",
    },
    workerEnvMap: {
      ...shared,
      LLM_PROVIDER: opts.llm,
      OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
      OLLAMA_MODEL: process.env.OLLAMA_MODEL ?? "llama3.2",
    },
  };
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  const effectiveMail: MailMode = opts.flyLimits ? "smtp" : opts.mail;
  const runId = `${Date.now()}`;
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const baseEnv = parseApiEnv({
    ...process.env,
    NODE_ENV: "development",
    MAIL_PROVIDER: effectiveMail === "mock" ? "mock" : "nodemailer",
    PORT: String(opts.port),
  });

  const scenarios: ScenarioName[] =
    opts.scenario === "all" ? ["auth", "reads", "uploads"] : [opts.scenario];

  log(
    `[init] Run ${runId} | scenarios=${scenarios.join(",")} | mode=${opts.flyLimits ? "fly-limits" : "native"} | llm=${opts.llm} | mail=${effectiveMail}`,
  );
  log("[init] Running database migrations & storage bucket initialization...");
  await runCheckedCommand(["bun", "run", "migration:run"]);

  const pdfPath = path.join(RESULTS_DIR, "sample-lab-report.pdf");
  const pdfBuf = writeSyntheticLabReportPdf(pdfPath, runId);
  log(`[init] Generated synthetic PDF fixture (${pdfBuf.byteLength} bytes) at ${pdfPath}`);

  const db = createDbPool({ connectionString: baseEnv.DATABASE_URL, max: 5 });
  const storage = createStorageClient({
    endpoint: baseEnv.STORAGE_ENDPOINT,
    region: baseEnv.STORAGE_REGION,
    accessKeyId: baseEnv.STORAGE_ACCESS_KEY,
    secretAccessKey: baseEnv.STORAGE_SECRET_KEY,
    forcePathStyle: true,
    bucket: baseEnv.STORAGE_BUCKET,
  });

  const manifestPath = path.join(RESULTS_DIR, "seed-manifest.json");
  let mailpitProc: ManagedProcess | null = null;
  let apiProc: ManagedProcess | null = null;
  let workerProc: ManagedProcess | null = null;

  try {
    log("[seed] Seeding isolated load-test users, sessions, reports, and observations...");
    const manifest = await seedLoadTestData({
      db,
      jwtSecret: baseEnv.SECRET_JWT_KEY,
      runId,
      manifestPath,
    });
    log(
      `[seed] Ready: ${manifest.authUsers.length} auth users, ${manifest.readUsers.length} read users (50 reports / 600 observations), ${manifest.uploadUsers.length} upload users`,
    );

    if (effectiveMail === "smtp") {
      mailpitProc = await startMailpitContainer(runId);
    }

    const { apiEnvMap, workerEnvMap } = buildRuntimeEnvMaps(baseEnv, opts, effectiveMail);
    log(`[boot] Starting API on http://127.0.0.1:${opts.port}...`);
    apiProc = await startApiService(opts, apiEnvMap, runId);

    if (scenarios.includes("uploads")) {
      log(`[boot] Starting Worker (LLM_PROVIDER=${opts.llm})...`);
      workerProc = await startWorkerService(opts, workerEnvMap, runId);
    }

    const apiUrl = `http://127.0.0.1:${opts.port}`;
    const reports: ScenarioRunReport[] = [];
    for (const scenario of scenarios) {
      reports.push(
        await runScenario({
          scenario,
          opts,
          manifest,
          apiUrl,
          db,
          rabbitmqUrl: baseEnv.RABBITMQ_URL,
          apiProc,
          workerProc,
          manifestPath,
          pdfPath,
        }),
      );
    }

    const latestSummaryPath = path.join(RESULTS_DIR, "latest-summary.json");
    fs.writeFileSync(
      latestSummaryPath,
      `${JSON.stringify({ runId, timestamp: new Date().toISOString(), options: opts, reports }, null, 2)}\n`,
    );
    printSummaryTable(reports, opts, effectiveMail);
    log(`[done] Saved structured summary to ${latestSummaryPath}`);
  } finally {
    await teardownServices([workerProc, apiProc, mailpitProc]);

    if (!opts.keepData) {
      log("[cleanup] Removing load-test users, cascaded rows, and MinIO objects...");
      const cleaned = await cleanupSeedData(db, storage, baseEnv.STORAGE_BUCKET, runId);
      log(
        `[cleanup] Deleted ${cleaned.deletedUsers} users and ${cleaned.deletedObjects} MinIO objects`,
      );
    } else {
      log(`[cleanup] Skipped (--keep-data set); runId=${runId}`);
    }

    await db.end();
  }
}

main().catch((error: unknown) => {
  logErr(`[loadtest] Fatal error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
