const numberFormatterCache = new Map<string, Intl.NumberFormat>();
const percentFormatterCache = new Map<string, Intl.NumberFormat>();

function getNumberFormatter(locale: string): Intl.NumberFormat {
  let formatter = numberFormatterCache.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 2,
      useGrouping: true,
    });
    numberFormatterCache.set(locale, formatter);
  }
  return formatter;
}

function getPercentFormatter(locale: string): Intl.NumberFormat {
  let formatter = percentFormatterCache.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    percentFormatterCache.set(locale, formatter);
  }
  return formatter;
}

export function formatNumericValue(value: number, locale = "en-US"): string {
  if (!Number.isFinite(value)) {
    return "—";
  }
  const normalized = Number.isInteger(value) ? value : Number(value.toFixed(2));
  return getNumberFormatter(locale).format(normalized === 0 ? 0 : normalized);
}

export function formatDeltaValue(current: number, previous: number, locale = "en-US"): string {
  const diff = Number((current - previous).toFixed(2));
  const sign = diff > 0 ? "+" : "";
  return `${sign}${formatNumericValue(diff, locale)}`;
}

export function formatNetChangeValue(
  points: readonly { value: number }[],
  locale = "en-US",
): string | null {
  if (points.length < 2) {
    return null;
  }
  const first = points[0].value;
  const last = points[points.length - 1].value;
  const delta = formatDeltaValue(last, first, locale);
  if (first === 0) {
    return delta;
  }
  const pct = ((last - first) / Math.abs(first)) * 100;
  const pctSign = pct > 0 ? "+" : "";
  return `${delta} (${pctSign}${getPercentFormatter(locale).format(pct)}%)`;
}

function parseUtcDate(dateStr: string): Date | null {
  const parts = dateStr.split("-");
  if (parts.length !== 3) {
    return null;
  }
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) {
    return null;
  }
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatAxisDate(dateStr: string, locale: string, includeYear = false): string {
  const parsed = parseUtcDate(dateStr);
  if (!parsed) {
    return dateStr;
  }
  return new Intl.DateTimeFormat(
    locale,
    includeYear
      ? { month: "short", year: "2-digit", timeZone: "UTC" }
      : { month: "short", day: "numeric", timeZone: "UTC" },
  ).format(parsed);
}

export function formatFullDate(dateStr: string, locale: string): string {
  const parsed = parseUtcDate(dateStr);
  if (!parsed) {
    return dateStr;
  }
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export interface FormatReferenceRangeOptions {
  unit?: string;
  prefix?: string;
  emptyFallback?: string | null;
  formatNumbers?: boolean;
  locale?: string;
}

export function formatReferenceRange(
  refLow: number | null,
  refHigh: number | null,
  options: FormatReferenceRangeOptions = {},
): string | null {
  const {
    unit = "",
    prefix = "",
    emptyFallback = null,
    formatNumbers = true,
    locale = "en-US",
  } = options;
  const formatVal = (val: number) =>
    formatNumbers ? formatNumericValue(val, locale) : String(val);
  const suffix = unit ? ` ${unit}` : "";

  if (refLow !== null && refHigh !== null) {
    return `${prefix}${formatVal(refLow)} – ${formatVal(refHigh)}${suffix}`;
  }
  if (refLow !== null) {
    return `${prefix}≥ ${formatVal(refLow)}${suffix}`;
  }
  if (refHigh !== null) {
    return `${prefix}≤ ${formatVal(refHigh)}${suffix}`;
  }
  return emptyFallback;
}
