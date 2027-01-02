import type { TrendPoint, TrendSeries } from "@health-vitals/contracts";
import { Maximize2 } from "lucide-react";
import type React from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ClinicalStatusBadge } from "@/components/ClinicalStatusBadge";
import type { BadgeTone } from "@/components/ui";
import { CHART_COLORS, getStatusChartColor } from "@/theme/chartColors";
import {
  formatAxisDate,
  formatFullDate,
  formatNumericValue,
  formatReferenceRange as formatSharedReferenceRange,
} from "@/utils/formatters";

export type BiomarkerStatus = "normal" | "high" | "low" | "neutral";

interface TrendChartProps {
  series: TrendSeries;
  onExpand?: () => void;
  embedded?: boolean;
}

const UPPERCASE_TOKENS: Record<string, string> = {
  ldl: "LDL",
  hdl: "HDL",
  vldl: "VLDL",
  hba1c: "HbA1c",
  egfr: "eGFR",
  gfr: "GFR",
  ast: "AST",
  alt: "ALT",
  tsh: "TSH",
  crp: "CRP",
  bun: "BUN",
};

export function evaluatePointStatus(
  value: number,
  refLow: number | null,
  refHigh: number | null,
): BiomarkerStatus {
  if (refLow === null && refHigh === null) {
    return "neutral";
  }
  if (refLow !== null && value < refLow) {
    return "low";
  }
  if (refHigh !== null && value > refHigh) {
    return "high";
  }
  return "normal";
}

export function formatFallbackBiomarkerName(canonicalName: string): string {
  return canonicalName
    .split("_")
    .map((word) => {
      const lower = word.toLowerCase();
      if (lower in UPPERCASE_TOKENS) {
        return UPPERCASE_TOKENS[lower];
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export { formatAxisDate, formatFullDate, formatNumericValue };

export function spansMultipleYears(points: readonly TrendPoint[]): boolean {
  const years = new Set<string>();
  for (const point of points) {
    const year = point.date.slice(0, 4);
    if (/^\d{4}$/.test(year)) {
      years.add(year);
      if (years.size > 1) {
        return true;
      }
    }
  }
  return false;
}

export function formatReferenceRange(
  refLow: number | null,
  refHigh: number | null,
  unit: string,
  locale = "en-US",
  prefix = "Ref: ",
): string | null {
  return formatSharedReferenceRange(refLow, refHigh, {
    prefix,
    unit,
    emptyFallback: null,
    locale,
  });
}

function computeNiceStep(rawStep: number): number {
  if (rawStep <= 0 || !Number.isFinite(rawStep)) {
    return 1;
  }
  const exponent = Math.floor(Math.log10(rawStep));
  const magnitude = 10 ** exponent;
  const normalized = rawStep / magnitude;
  if (normalized <= 1) {
    return magnitude;
  }
  if (normalized <= 2) {
    return 2 * magnitude;
  }
  if (normalized <= 5) {
    return 5 * magnitude;
  }
  return 10 * magnitude;
}

export function computeYDomain(
  points: TrendPoint[],
  refLow: number | null,
  refHigh: number | null,
  paddingRatio = 0.18,
): [number, number] {
  const values: number[] = points.map((p) => p.value);
  if (refLow !== null) {
    values.push(refLow);
  }
  if (refHigh !== null) {
    values.push(refHigh);
  }
  if (values.length === 0) {
    return [0, 100];
  }

  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal;
  const padding = span === 0 ? Math.max(Math.abs(maxVal) * 0.15, 1) : span * paddingRatio;

  const paddedMin = minVal >= 0 ? Math.max(0, minVal - padding) : minVal - padding;
  const paddedMax = maxVal + padding;
  const step = computeNiceStep((paddedMax - paddedMin) / 4);

  const niceMin = Math.floor(paddedMin / step) * step;
  const niceMax = Math.ceil(paddedMax / step) * step;
  return [
    minVal >= 0 ? Math.max(0, Number(niceMin.toFixed(2))) : Number(niceMin.toFixed(2)),
    Number(niceMax.toFixed(2)),
  ];
}

export function getStatusTone(status: BiomarkerStatus): BadgeTone | null {
  switch (status) {
    case "normal":
      return "success";
    case "high":
    case "low":
      return "error";
    default:
      return null;
  }
}

interface DotProps {
  cx?: number;
  cy?: number;
  payload?: TrendPoint;
  radius?: number;
}

export const CustomDot: React.FC<DotProps> = ({ cx, cy, payload, radius = 4 }) => {
  if (!payload || cx === undefined || cy === undefined) {
    return null;
  }
  const status = evaluatePointStatus(payload.value, payload.reference_low, payload.reference_high);
  const color = getStatusChartColor(status);

  return (
    <circle
      cx={cx}
      cy={cy}
      r={radius}
      fill={color}
      stroke={CHART_COLORS.dotStroke}
      strokeWidth={1.5}
    />
  );
};

export const ActiveDot: React.FC<DotProps> = ({ cx, cy, payload, radius = 6 }) => {
  if (!payload || cx === undefined || cy === undefined) {
    return null;
  }
  const status = evaluatePointStatus(payload.value, payload.reference_low, payload.reference_high);
  const color = getStatusChartColor(status);

  return (
    <circle
      cx={cx}
      cy={cy}
      r={radius}
      fill={color}
      stroke={CHART_COLORS.dotStroke}
      strokeWidth={2}
    />
  );
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TrendPoint }>;
  unit: string;
  locale: string;
  statusLabels: Record<BiomarkerStatus, string>;
  referencePrefix?: string;
}

export const CustomTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  unit,
  locale,
  statusLabels,
  referencePrefix = "Ref: ",
}) => {
  const point = payload?.[0]?.payload;
  if (!active || !point) {
    return null;
  }

  const status = evaluatePointStatus(point.value, point.reference_low, point.reference_high);
  const refText = formatReferenceRange(
    point.reference_low,
    point.reference_high,
    unit,
    locale,
    referencePrefix,
  );

  return (
    <div className="rounded-lg bg-surface-elevated border border-outline-variant shadow-lg shadow-on-surface/10 px-3 py-2.5 text-xs min-w-[168px]">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="font-mono text-caption font-medium text-on-surface-variant tabular-nums">
          {formatFullDate(point.date, locale)}
        </span>
        <ClinicalStatusBadge status={status} label={statusLabels[status]} />
      </div>

      <div className="flex items-baseline gap-1">
        <span className="font-mono text-base font-bold text-on-surface tabular-nums">
          {formatNumericValue(point.value, locale)}
        </span>
        {unit && (
          <span className="font-mono text-caption font-medium text-on-surface-variant">{unit}</span>
        )}
      </div>

      {refText && (
        <p className="mt-1 pt-1 border-t border-outline-variant/70 font-mono text-caption text-on-surface-variant tabular-nums">
          {refText}
        </p>
      )}
    </div>
  );
};

export const TrendChart: React.FC<TrendChartProps> = ({ series, onExpand, embedded = false }) => {
  const { t, i18n } = useTranslation("dashboard");
  const { points, unit, canonical_name } = series;
  const locale = i18n.language || "pt-BR";

  const displayName = t(`biomarkers.${canonical_name}`, {
    defaultValue: formatFallbackBiomarkerName(canonical_name),
  });
  const latestPoint = points.length > 0 ? points[points.length - 1] : null;

  const refLow =
    latestPoint?.reference_low ??
    points.find((p) => p.reference_low !== null)?.reference_low ??
    null;
  const refHigh =
    latestPoint?.reference_high ??
    points.find((p) => p.reference_high !== null)?.reference_high ??
    null;

  const latestStatus = latestPoint
    ? evaluatePointStatus(latestPoint.value, refLow, refHigh)
    : "neutral";
  const statusLabels: Record<BiomarkerStatus, string> = {
    normal: t("chart.status.normal"),
    high: t("chart.status.high"),
    low: t("chart.status.low"),
    neutral: t("chart.status.neutral"),
  };
  const referencePrefix = t("chart.referencePrefix");
  const refRangeText = formatReferenceRange(refLow, refHigh, unit, locale, referencePrefix);
  const yDomain = computeYDomain(points, refLow, refHigh);
  const maxYTick = Math.max(Math.abs(yDomain[0]), Math.abs(yDomain[1]));
  const yAxisWidth = maxYTick >= 10000 ? 68 : 54;
  const includeYearOnAxis = spansMultipleYears(points);

  const chartCanvas = (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={points} margin={{ top: 14, right: 16, left: 4, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART_COLORS.grid} />
        <XAxis
          dataKey="date"
          axisLine={false}
          tickLine={false}
          tick={{ fill: CHART_COLORS.tick, fontSize: 12, fontFamily: "var(--font-mono)" }}
          tickFormatter={(value: string) => formatAxisDate(value, locale, includeYearOnAxis)}
          padding={{ left: 10, right: 16 }}
          dy={6}
          minTickGap={16}
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          width={yAxisWidth}
          tick={{ fill: CHART_COLORS.tick, fontSize: 12, fontFamily: "var(--font-mono)" }}
          tickFormatter={(value: number) => formatNumericValue(value, locale)}
          domain={yDomain}
          tickCount={5}
        />
        <Tooltip
          content={
            <CustomTooltip
              unit={unit}
              locale={locale}
              statusLabels={statusLabels}
              referencePrefix={referencePrefix}
            />
          }
          cursor={{ stroke: CHART_COLORS.axis, strokeWidth: 1, strokeDasharray: "3 3" }}
        />
        {refLow !== null && refHigh !== null && (
          <ReferenceArea
            y1={refLow}
            y2={refHigh}
            fill={CHART_COLORS.referenceFill}
            fillOpacity={0.09}
            stroke="none"
          />
        )}
        {refLow !== null && (
          <ReferenceLine
            y={refLow}
            stroke={CHART_COLORS.referenceStroke}
            strokeOpacity={0.5}
            strokeDasharray="4 3"
            label={{
              value: formatNumericValue(refLow, locale),
              position: "insideBottomRight",
              fill: CHART_COLORS.referenceLabel,
              fontSize: 12,
              fontFamily: "var(--font-mono)",
            }}
          />
        )}
        {refHigh !== null && (
          <ReferenceLine
            y={refHigh}
            stroke={CHART_COLORS.referenceStroke}
            strokeOpacity={0.5}
            strokeDasharray="4 3"
            label={{
              value: formatNumericValue(refHigh, locale),
              position: "insideTopRight",
              fill: CHART_COLORS.referenceLabel,
              fontSize: 12,
              fontFamily: "var(--font-mono)",
            }}
          />
        )}
        <Line
          type="monotone"
          dataKey="value"
          stroke={CHART_COLORS.line}
          strokeWidth={2.5}
          dot={<CustomDot radius={4} />}
          activeDot={<ActiveDot radius={6} />}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );

  if (embedded) {
    return <div className="w-full h-full min-h-[250px]">{chartCanvas}</div>;
  }

  return (
    <div className="group bg-surface-elevated p-4 sm:p-5 rounded-lg border border-outline-variant shadow-card hover:border-primary/40 hover:shadow-card-hover transition-colors flex flex-col h-full overflow-hidden">
      {/* Header: Name + Status Pill + Expand Button */}
      <div className="flex items-start justify-between gap-2">
        {onExpand ? (
          <button
            type="button"
            onClick={onExpand}
            title={t("chart.expand")}
            className="font-display text-sm font-semibold text-on-surface hover:text-primary truncate text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-sm"
          >
            {displayName}
          </button>
        ) : (
          <h3
            className="font-display text-sm font-semibold text-on-surface truncate"
            title={displayName}
          >
            {displayName}
          </h3>
        )}
        <div className="flex items-center gap-1.5 shrink-0">
          <ClinicalStatusBadge status={latestStatus} label={statusLabels[latestStatus]} />
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              aria-label={`${t("chart.expand")}: ${displayName}`}
              title={t("chart.expand")}
              className="p-1 rounded-md text-on-surface-variant hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Latest Value & Reference Range */}
      <div className="mt-1.5 mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-2xl font-bold text-on-surface tabular-nums leading-none">
            {latestPoint ? formatNumericValue(latestPoint.value, locale) : "—"}
          </span>
          {unit && (
            <span className="font-mono text-xs font-medium text-on-surface-variant">{unit}</span>
          )}
        </div>

        {refRangeText ? (
          <span className="font-mono text-caption font-medium text-on-surface-variant tabular-nums">
            {refRangeText}
          </span>
        ) : (
          <span className="text-caption font-medium text-on-surface-variant/75">
            {t("chart.noReference")}
          </span>
        )}
      </div>

      {/* Chart Canvas */}
      <div className="flex-1 w-full min-h-[140px]">{chartCanvas}</div>
    </div>
  );
};
