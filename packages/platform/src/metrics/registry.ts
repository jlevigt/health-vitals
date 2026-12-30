/**
 * Zero-dependency Prometheus text-format (0.0.4) metrics registry.
 *
 * Designed for single-instance Node/Bun deployments with bounded cardinality
 * (`DEFAULT_MAX_SERIES`) and safe bucket ordering.
 */

export const PROMETHEUS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";
export const DEFAULT_MAX_SERIES = 1_000;

export type MetricLabels = Record<string, string | number>;

export interface MetricOptions {
  name: string;
  help: string;
  labelNames?: readonly string[];
  maxSeries?: number;
}

export interface HistogramOptions extends MetricOptions {
  buckets: readonly number[];
}

interface MetricCollector {
  serialize(): string;
}

const METRIC_NAME_RE = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const UUID_SEGMENT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_RE = /^\d+$/;
const LONG_HEX_SEGMENT_RE = /^[0-9a-f]{24,}$/i;

export function escapeHelp(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n");
}

export function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

/**
 * Normalize HTTP paths so dynamic identifiers do not explode metric cardinality.
 * Strips query strings/hashes, removes trailing slashes (except root), and
 * collapses UUID, numeric, and long hex segments to `:id`.
 */
export function normalizeRoute(rawPath: string): string {
  const withoutQuery = (rawPath.split("?")[0] ?? "").split("#")[0] ?? "";
  if (!withoutQuery || withoutQuery === "/") {
    return "/";
  }

  const normalizedSegments = withoutQuery
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      if (
        UUID_SEGMENT_RE.test(segment) ||
        NUMERIC_SEGMENT_RE.test(segment) ||
        LONG_HEX_SEGMENT_RE.test(segment)
      ) {
        return ":id";
      }
      return segment;
    });

  return normalizedSegments.length === 0 ? "/" : `/${normalizedSegments.join("/")}`;
}

function validateMetricOptions(options: MetricOptions): readonly string[] {
  if (!METRIC_NAME_RE.test(options.name)) {
    throw new Error(`Invalid Prometheus metric name: "${options.name}"`);
  }
  const labelNames = options.labelNames ?? [];
  for (const labelName of labelNames) {
    if (!LABEL_NAME_RE.test(labelName)) {
      throw new Error(`Invalid Prometheus label name "${labelName}" on metric "${options.name}"`);
    }
  }
  return [...labelNames];
}

function formatLabels(labelNames: readonly string[], labels: MetricLabels): string {
  if (labelNames.length === 0) {
    return "";
  }
  const pairs: string[] = [];
  for (const key of labelNames) {
    const rawValue = labels[key];
    const stringValue = rawValue === undefined ? "" : String(rawValue);
    pairs.push(`${key}="${escapeLabelValue(stringValue)}"`);
  }
  return `{${pairs.join(",")}}`;
}

function sanitizeBuckets(rawBuckets: readonly number[]): number[] {
  const uniqueFinite = new Set<number>();
  for (const bucket of rawBuckets) {
    if (Number.isFinite(bucket)) {
      uniqueFinite.add(bucket);
    }
  }
  return [...uniqueFinite].sort((a, b) => a - b);
}

function headerLines(
  name: string,
  help: string,
  type: "counter" | "gauge" | "histogram",
): string[] {
  return [`# HELP ${name} ${escapeHelp(help)}`, `# TYPE ${name} ${type}`];
}

function normalizeSampleValue(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export class Counter implements MetricCollector {
  private readonly name: string;
  private readonly help: string;
  private readonly labelNames: readonly string[];
  private readonly maxSeries: number;
  private readonly values = new Map<string, number>();

  constructor(options: MetricOptions) {
    this.name = options.name;
    this.help = options.help;
    this.labelNames = validateMetricOptions(options);
    this.maxSeries = options.maxSeries ?? DEFAULT_MAX_SERIES;
  }

  inc(labels: MetricLabels = {}, value = 1): void {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`Counter "${this.name}" cannot be incremented by ${String(value)}`);
    }
    const key = formatLabels(this.labelNames, labels);
    const existing = this.values.get(key);
    if (existing === undefined) {
      if (this.values.size >= this.maxSeries) {
        return;
      }
      this.values.set(key, value);
      return;
    }
    this.values.set(key, existing + value);
  }

  get(labels: MetricLabels = {}): number {
    return this.values.get(formatLabels(this.labelNames, labels)) ?? 0;
  }

  serialize(): string {
    const lines = headerLines(this.name, this.help, "counter");
    if (this.values.size === 0 && this.labelNames.length === 0) {
      lines.push(`${this.name} 0`);
      return lines.join("\n");
    }
    for (const [labelSuffix, value] of this.values) {
      lines.push(`${this.name}${labelSuffix} ${normalizeSampleValue(value)}`);
    }
    return lines.join("\n");
  }
}

export class Gauge implements MetricCollector {
  private readonly name: string;
  private readonly help: string;
  private readonly labelNames: readonly string[];
  private readonly maxSeries: number;
  private readonly values = new Map<string, number>();

  constructor(options: MetricOptions) {
    this.name = options.name;
    this.help = options.help;
    this.labelNames = validateMetricOptions(options);
    this.maxSeries = options.maxSeries ?? DEFAULT_MAX_SERIES;
  }

  set(value: number, labels: MetricLabels = {}): void {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Gauge "${this.name}" cannot be set to ${String(value)}`);
    }
    const key = formatLabels(this.labelNames, labels);
    if (!this.values.has(key) && this.values.size >= this.maxSeries) {
      return;
    }
    this.values.set(key, value);
  }

  inc(labels: MetricLabels = {}, value = 1): void {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Gauge "${this.name}" cannot be incremented by ${String(value)}`);
    }
    const key = formatLabels(this.labelNames, labels);
    const existing = this.values.get(key);
    if (existing === undefined) {
      if (this.values.size >= this.maxSeries) {
        return;
      }
      this.values.set(key, value);
      return;
    }
    this.values.set(key, existing + value);
  }

  dec(labels: MetricLabels = {}, value = 1): void {
    this.inc(labels, -value);
  }

  get(labels: MetricLabels = {}): number {
    return this.values.get(formatLabels(this.labelNames, labels)) ?? 0;
  }

  serialize(): string {
    const lines = headerLines(this.name, this.help, "gauge");
    if (this.values.size === 0 && this.labelNames.length === 0) {
      lines.push(`${this.name} 0`);
      return lines.join("\n");
    }
    for (const [labelSuffix, value] of this.values) {
      lines.push(`${this.name}${labelSuffix} ${normalizeSampleValue(value)}`);
    }
    return lines.join("\n");
  }
}

interface HistogramEntry {
  labels: MetricLabels;
  bucketCounts: number[];
  sum: number;
  count: number;
}

export class Histogram implements MetricCollector {
  private readonly name: string;
  private readonly help: string;
  private readonly labelNames: readonly string[];
  private readonly buckets: number[];
  private readonly maxSeries: number;
  private readonly entries = new Map<string, HistogramEntry>();

  constructor(options: HistogramOptions) {
    this.name = options.name;
    this.help = options.help;
    this.labelNames = validateMetricOptions(options);
    if (this.labelNames.includes("le")) {
      throw new Error(`Histogram "${options.name}" cannot use reserved label name "le"`);
    }
    this.buckets = sanitizeBuckets(options.buckets);
    this.maxSeries = options.maxSeries ?? DEFAULT_MAX_SERIES;
  }

  observe(value: number, labels: MetricLabels = {}): void {
    if (!Number.isFinite(value) || value < 0) {
      return;
    }
    const key = formatLabels(this.labelNames, labels);
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.maxSeries) {
        return;
      }
      entry = {
        labels: { ...labels },
        bucketCounts: new Array<number>(this.buckets.length).fill(0),
        sum: 0,
        count: 0,
      };
      this.entries.set(key, entry);
    }

    for (let i = 0; i < this.buckets.length; i++) {
      const upperBound = this.buckets[i];
      if (upperBound !== undefined && value <= upperBound) {
        entry.bucketCounts[i] = (entry.bucketCounts[i] ?? 0) + 1;
      }
    }
    entry.sum += value;
    entry.count += 1;
  }

  getCount(labels: MetricLabels = {}): number {
    return this.entries.get(formatLabels(this.labelNames, labels))?.count ?? 0;
  }

  getSum(labels: MetricLabels = {}): number {
    return this.entries.get(formatLabels(this.labelNames, labels))?.sum ?? 0;
  }

  private serializeEntry(lines: string[], labelSuffix: string, entry: HistogramEntry): void {
    const bucketLabelNames = [...this.labelNames, "le"];
    for (let i = 0; i < this.buckets.length; i++) {
      const upperBound = this.buckets[i] ?? 0;
      const bucketLabels = formatLabels(bucketLabelNames, {
        ...entry.labels,
        le: upperBound,
      });
      lines.push(`${this.name}_bucket${bucketLabels} ${entry.bucketCounts[i] ?? 0}`);
    }
    const infLabels = formatLabels(bucketLabelNames, { ...entry.labels, le: "+Inf" });
    lines.push(`${this.name}_bucket${infLabels} ${entry.count}`);
    lines.push(`${this.name}_sum${labelSuffix} ${normalizeSampleValue(entry.sum)}`);
    lines.push(`${this.name}_count${labelSuffix} ${entry.count}`);
  }

  serialize(): string {
    const lines = headerLines(this.name, this.help, "histogram");
    if (this.entries.size === 0 && this.labelNames.length === 0) {
      this.serializeEntry(lines, "", {
        labels: {},
        bucketCounts: new Array<number>(this.buckets.length).fill(0),
        sum: 0,
        count: 0,
      });
      return lines.join("\n");
    }
    for (const [labelSuffix, entry] of this.entries) {
      this.serializeEntry(lines, labelSuffix, entry);
    }
    return lines.join("\n");
  }
}

export class MetricsRegistry {
  private readonly metrics = new Map<string, MetricCollector>();
  private readonly collectors: Array<() => void> = [];

  private assertUniqueName(name: string): void {
    if (this.metrics.has(name)) {
      throw new Error(`Metric "${name}" is already registered`);
    }
  }

  createCounter(options: MetricOptions): Counter {
    this.assertUniqueName(options.name);
    const counter = new Counter(options);
    this.metrics.set(options.name, counter);
    return counter;
  }

  createGauge(options: MetricOptions): Gauge {
    this.assertUniqueName(options.name);
    const gauge = new Gauge(options);
    this.metrics.set(options.name, gauge);
    return gauge;
  }

  createHistogram(options: HistogramOptions): Histogram {
    this.assertUniqueName(options.name);
    const histogram = new Histogram(options);
    this.metrics.set(options.name, histogram);
    return histogram;
  }

  registerCollector(collector: () => void): void {
    this.collectors.push(collector);
  }

  collect(): string {
    for (const collector of this.collectors) {
      collector();
    }
    const blocks: string[] = [];
    for (const metric of this.metrics.values()) {
      blocks.push(metric.serialize());
    }
    return blocks.length === 0 ? "" : `${blocks.join("\n")}\n`;
  }
}
