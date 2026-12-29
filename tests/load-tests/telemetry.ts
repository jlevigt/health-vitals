import fs from "node:fs";
import type { Database } from "../../packages/platform/src/index.ts";

export interface TelemetrySample {
  timestamp: string;
  apiRssMb: number | null;
  apiHeapMb: number | null;
  apiSwapMb: number | null;
  apiCpuPct: number | null;
  apiHealthy: boolean | null;
  workerRssMb: number | null;
  workerSwapMb: number | null;
  workerCpuPct: number | null;
  queueReady: number | null;
  queueUnacked: number | null;
  queuePublishRate: number | null;
  queueDeliverRate: number | null;
  pgActiveConns: number | null;
  pgIdleConns: number | null;
  fileStatuses: Record<string, number>;
}

export interface TelemetrySummary {
  sampleCount: number;
  peakApiRssMb: number | null;
  peakApiHeapMb: number | null;
  peakApiSwapMb: number | null;
  peakApiCpuPct: number | null;
  apiHealthFailures: number;
  peakWorkerRssMb: number | null;
  peakWorkerSwapMb: number | null;
  peakWorkerCpuPct: number | null;
  peakQueueReady: number | null;
  peakQueueUnacked: number | null;
  peakPgActiveConns: number | null;
  finalFileStatuses: Record<string, number>;
}

interface CpuSnapshot {
  ticks: number;
  wallMs: number;
}

function readProcMemoryMb(pid: number): { rssMb: number | null; swapMb: number | null } {
  try {
    const text = fs.readFileSync(`/proc/${pid}/status`, "utf-8");
    const rssMatch = /^VmRSS:\s+(\d+)\s+kB$/m.exec(text);
    const swapMatch = /^VmSwap:\s+(\d+)\s+kB$/m.exec(text);
    return {
      rssMb: rssMatch ? Math.round((Number(rssMatch[1]) / 1024) * 10) / 10 : null,
      swapMb: swapMatch ? Math.round((Number(swapMatch[1]) / 1024) * 10) / 10 : null,
    };
  } catch {
    return { rssMb: null, swapMb: null };
  }
}

function readProcCpuTicks(pid: number): number | null {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf-8");
    const closeParen = stat.lastIndexOf(")");
    if (closeParen < 0) return null;
    const fields = stat
      .slice(closeParen + 2)
      .trim()
      .split(/\s+/);
    // utime = field[11], stime = field[12] (0-indexed after comm + state)
    const utime = Number(fields[11]);
    const stime = Number(fields[12]);
    if (Number.isNaN(utime) || Number.isNaN(stime)) return null;
    return utime + stime;
  } catch {
    return null;
  }
}

function parseSizeToMb(raw: string): number | null {
  const match = /^([\d.]+)\s*([KMG]i?B|B)$/i.exec(raw.trim());
  if (!match) return null;
  const val = Number(match[1]);
  const unit = match[2].toUpperCase();
  if (unit === "B") return Math.round((val / (1024 * 1024)) * 10) / 10;
  if (unit === "KB" || unit === "KIB") return Math.round((val / 1024) * 10) / 10;
  if (unit === "MB" || unit === "MIB") return Math.round(val * 10) / 10;
  if (unit === "GB" || unit === "GIB") return Math.round(val * 1024 * 10) / 10;
  return null;
}

async function readDockerContainerStats(
  containerName: string,
): Promise<{ rssMb: number | null; cpuPct: number | null }> {
  try {
    const proc = Bun.spawn(
      ["docker", "stats", "--no-stream", "--format", "{{json .}}", containerName],
      { stdout: "pipe", stderr: "ignore" },
    );
    const out = (await new Response(proc.stdout).text()).trim();
    if (!out) return { rssMb: null, cpuPct: null };
    const parsed = JSON.parse(out) as { MemUsage?: string; CPUPerc?: string };
    const memUsedPart = parsed.MemUsage?.split("/")[0]?.trim() ?? "";
    const cpuRaw = parsed.CPUPerc?.replace("%", "").trim() ?? "";
    return {
      rssMb: parseSizeToMb(memUsedPart),
      cpuPct: cpuRaw ? Math.round(Number(cpuRaw) * 10) / 10 : null,
    };
  } catch {
    return { rssMb: null, cpuPct: null };
  }
}

function parseRabbitAuth(rabbitmqUrl: string): { user: string; pass: string } {
  try {
    const parsed = new URL(rabbitmqUrl);
    return {
      user: decodeURIComponent(parsed.username || "guest"),
      pass: decodeURIComponent(parsed.password || "guest"),
    };
  } catch {
    return { user: "guest", pass: "guest" };
  }
}

export interface TelemetryCollectorOptions {
  apiUrl: string;
  db: Database;
  rabbitmqUrl: string;
  rabbitmqMgmtUrl?: string;
  userIds: string[];
  apiPid?: number | null;
  workerPid?: number | null;
  apiContainerName?: string | null;
  workerContainerName?: string | null;
  intervalMs?: number;
}

export class TelemetryCollector {
  private readonly samples: TelemetrySample[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;
  private prevApiCpu: CpuSnapshot | null = null;
  private prevWorkerCpu: CpuSnapshot | null = null;
  private readonly rabbitAuthHeader: string;
  private readonly rabbitQueueUrl: string;

  constructor(private readonly opts: TelemetryCollectorOptions) {
    const { user, pass } = parseRabbitAuth(opts.rabbitmqUrl);
    this.rabbitAuthHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
    const mgmtBase = (opts.rabbitmqMgmtUrl ?? "http://127.0.0.1:15672").replace(/\/$/, "");
    this.rabbitQueueUrl = `${mgmtBase}/api/queues/%2F/file_processing`;
  }

  private computeProcCpuPct(
    pid: number,
    prev: CpuSnapshot | null,
  ): {
    pct: number | null;
    next: CpuSnapshot | null;
  } {
    const ticks = readProcCpuTicks(pid);
    const now = Date.now();
    if (ticks === null) return { pct: null, next: prev };
    const next = { ticks, wallMs: now };
    if (!prev || now <= prev.wallMs) return { pct: null, next };
    // Linux USER_HZ is almost universally 100 ticks/sec
    const deltaSec = (now - prev.wallMs) / 1000;
    const cpuSec = (ticks - prev.ticks) / 100;
    return {
      pct: Math.max(0, Math.round((cpuSec / deltaSec) * 1000) / 10),
      next,
    };
  }

  private async captureApiHealth(): Promise<{
    rssMb: number | null;
    heapMb: number | null;
    healthy: boolean;
  }> {
    try {
      const res = await fetch(`${this.opts.apiUrl}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      const body = (await res.json()) as {
        memory?: { rss?: number; heapUsed?: number };
      };
      return {
        healthy: res.status === 200,
        rssMb:
          typeof body.memory?.rss === "number"
            ? Math.round((body.memory.rss / (1024 * 1024)) * 10) / 10
            : null,
        heapMb:
          typeof body.memory?.heapUsed === "number"
            ? Math.round((body.memory.heapUsed / (1024 * 1024)) * 10) / 10
            : null,
      };
    } catch {
      return { rssMb: null, heapMb: null, healthy: false };
    }
  }

  private async captureProcessStats(
    pid: number | null | undefined,
    containerName: string | null | undefined,
    prevCpu: CpuSnapshot | null,
  ): Promise<{
    rssMb: number | null;
    swapMb: number | null;
    cpuPct: number | null;
    nextCpu: CpuSnapshot | null;
  }> {
    if (pid) {
      const procMem = readProcMemoryMb(pid);
      const cpu = this.computeProcCpuPct(pid, prevCpu);
      return {
        rssMb: procMem.rssMb,
        swapMb: procMem.swapMb,
        cpuPct: cpu.pct,
        nextCpu: cpu.next,
      };
    }
    if (containerName) {
      const stats = await readDockerContainerStats(containerName);
      return { rssMb: stats.rssMb, swapMb: null, cpuPct: stats.cpuPct, nextCpu: prevCpu };
    }
    return { rssMb: null, swapMb: null, cpuPct: null, nextCpu: prevCpu };
  }

  private async captureQueueStats(): Promise<{
    ready: number | null;
    unacked: number | null;
    publishRate: number | null;
    deliverRate: number | null;
  }> {
    try {
      const qRes = await fetch(this.rabbitQueueUrl, {
        headers: { Authorization: this.rabbitAuthHeader },
        signal: AbortSignal.timeout(1500),
      });
      if (!qRes.ok) {
        return { ready: null, unacked: null, publishRate: null, deliverRate: null };
      }
      const qData = (await qRes.json()) as {
        messages_ready?: number;
        messages_unacknowledged?: number;
        message_stats?: {
          publish_details?: { rate?: number };
          deliver_get_details?: { rate?: number };
        };
      };
      return {
        ready: qData.messages_ready ?? 0,
        unacked: qData.messages_unacknowledged ?? 0,
        publishRate: qData.message_stats?.publish_details?.rate ?? 0,
        deliverRate: qData.message_stats?.deliver_get_details?.rate ?? 0,
      };
    } catch {
      return { ready: null, unacked: null, publishRate: null, deliverRate: null };
    }
  }

  private async capturePostgresStats(): Promise<{
    activeConns: number | null;
    idleConns: number | null;
    fileStatuses: Record<string, number>;
  }> {
    const fileStatuses: Record<string, number> = {};
    try {
      const connRes = await this.opts.db.query<{ state: string | null; count: string }>(
        `SELECT state, COUNT(*)::text AS count
         FROM pg_stat_activity
         WHERE datname = current_database()
         GROUP BY state`,
      );
      let activeConns = 0;
      let idleConns = 0;
      for (const row of connRes.rows) {
        const count = Number.parseInt(row.count, 10);
        if (row.state === "active") activeConns += count;
        else if (row.state === "idle" || row.state === "idle in transaction") idleConns += count;
      }

      if (this.opts.userIds.length > 0) {
        const fileRes = await this.opts.db.query<{ status: string; count: string }>(
          `SELECT status, COUNT(*)::text AS count
           FROM files
           WHERE user_id = ANY($1::uuid[])
           GROUP BY status`,
          [this.opts.userIds],
        );
        for (const row of fileRes.rows) {
          fileStatuses[row.status] = Number.parseInt(row.count, 10);
        }
      }
      return { activeConns, idleConns, fileStatuses };
    } catch {
      return { activeConns: null, idleConns: null, fileStatuses };
    }
  }

  async captureOnce(): Promise<TelemetrySample> {
    const [health, apiStats, workerStats, queueStats, pgStats] = await Promise.all([
      this.captureApiHealth(),
      this.captureProcessStats(this.opts.apiPid, this.opts.apiContainerName, this.prevApiCpu),
      this.captureProcessStats(
        this.opts.workerPid,
        this.opts.workerContainerName,
        this.prevWorkerCpu,
      ),
      this.captureQueueStats(),
      this.capturePostgresStats(),
    ]);

    this.prevApiCpu = apiStats.nextCpu;
    this.prevWorkerCpu = workerStats.nextCpu;

    const sample: TelemetrySample = {
      timestamp: new Date().toISOString(),
      apiRssMb: apiStats.rssMb ?? health.rssMb,
      apiHeapMb: health.heapMb,
      apiSwapMb: apiStats.swapMb,
      apiCpuPct: apiStats.cpuPct,
      apiHealthy: health.healthy,
      workerRssMb: workerStats.rssMb,
      workerSwapMb: workerStats.swapMb,
      workerCpuPct: workerStats.cpuPct,
      queueReady: queueStats.ready,
      queueUnacked: queueStats.unacked,
      queuePublishRate: queueStats.publishRate,
      queueDeliverRate: queueStats.deliverRate,
      pgActiveConns: pgStats.activeConns,
      pgIdleConns: pgStats.idleConns,
      fileStatuses: pgStats.fileStatuses,
    };

    this.samples.push(sample);
    return sample;
  }

  start(): void {
    const intervalMs = this.opts.intervalMs ?? 500;
    void this.captureOnce();
    this.timer = setInterval(() => {
      if (this.inFlight) return;
      this.inFlight = true;
      void this.captureOnce().finally(() => {
        this.inFlight = false;
      });
    }, intervalMs);
    this.timer.unref();
  }

  async stop(): Promise<TelemetrySummary> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.captureOnce();
    return this.summarize();
  }

  summarize(): TelemetrySummary {
    const maxOf = (values: Array<number | null>): number | null => {
      const nums = values.filter((v): v is number => v !== null);
      return nums.length > 0 ? Math.max(...nums) : null;
    };

    const lastSample = this.samples[this.samples.length - 1];
    return {
      sampleCount: this.samples.length,
      peakApiRssMb: maxOf(this.samples.map((s) => s.apiRssMb)),
      peakApiHeapMb: maxOf(this.samples.map((s) => s.apiHeapMb)),
      peakApiSwapMb: maxOf(this.samples.map((s) => s.apiSwapMb)),
      peakApiCpuPct: maxOf(this.samples.map((s) => s.apiCpuPct)),
      apiHealthFailures: this.samples.filter((s) => s.apiHealthy === false).length,
      peakWorkerRssMb: maxOf(this.samples.map((s) => s.workerRssMb)),
      peakWorkerSwapMb: maxOf(this.samples.map((s) => s.workerSwapMb)),
      peakWorkerCpuPct: maxOf(this.samples.map((s) => s.workerCpuPct)),
      peakQueueReady: maxOf(this.samples.map((s) => s.queueReady)),
      peakQueueUnacked: maxOf(this.samples.map((s) => s.queueUnacked)),
      peakPgActiveConns: maxOf(this.samples.map((s) => s.pgActiveConns)),
      finalFileStatuses: lastSample?.fileStatuses ?? {},
    };
  }
}
