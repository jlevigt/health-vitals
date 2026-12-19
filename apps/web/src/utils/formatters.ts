export function formatNumericValue(value: number): string {
  return Number.isInteger(value) ? String(value) : Number(value.toFixed(2)).toString();
}

export interface FormatReferenceRangeOptions {
  unit?: string;
  prefix?: string;
  emptyFallback?: string | null;
  formatNumbers?: boolean;
}

export function formatReferenceRange(
  refLow: number | null,
  refHigh: number | null,
  options: FormatReferenceRangeOptions = {},
): string | null {
  const { unit = "", prefix = "", emptyFallback = null, formatNumbers = true } = options;
  const formatVal = (val: number) => (formatNumbers ? formatNumericValue(val) : String(val));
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
