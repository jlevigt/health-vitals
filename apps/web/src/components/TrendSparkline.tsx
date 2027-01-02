import type { TrendPoint } from "@health-vitals/contracts";
import type React from "react";
import { useTranslation } from "react-i18next";
import type { ClinicalStatus } from "@/pages/dashboard/healthProfiles";
import { CHART_COLORS } from "@/theme/chartColors";
import { cn } from "@/utils/cn";

export interface TrendSparklineProps {
  points: readonly TrendPoint[];
  label: string;
  status: ClinicalStatus;
  refLow?: number | null;
  refHigh?: number | null;
  className?: string;
}

const VIEWBOX_WIDTH = 120;
const VIEWBOX_HEIGHT = 32;
const PADDING_X = 4;
const PADDING_Y = 4;

const STATUS_STROKE_COLOR: Record<ClinicalStatus, string> = {
  normal: CHART_COLORS.statusNormal,
  low: CHART_COLORS.statusOutOfRange,
  high: CHART_COLORS.statusOutOfRange,
  unknown: CHART_COLORS.statusNeutral,
};

interface SparklineGeometry {
  polylinePoints: string;
  lastPoint: { x: number; y: number } | null;
  refBand: { y: number; height: number } | null;
}

function sortByDate(points: readonly TrendPoint[]): TrendPoint[] {
  return [...points].sort((a, b) => a.date.localeCompare(b.date));
}

function computeScaleY(minVal: number, maxVal: number): (value: number) => number {
  const usableHeight = VIEWBOX_HEIGHT - PADDING_Y * 2;
  const span = maxVal - minVal;
  if (span === 0) {
    return () => VIEWBOX_HEIGHT / 2;
  }
  return (value: number) => VIEWBOX_HEIGHT - PADDING_Y - ((value - minVal) / span) * usableHeight;
}

function computeGeometry(
  points: readonly TrendPoint[],
  refLow: number | null | undefined,
  refHigh: number | null | undefined,
): SparklineGeometry {
  if (points.length === 0) {
    return { polylinePoints: "", lastPoint: null, refBand: null };
  }

  const ordered = sortByDate(points);
  const values = ordered.map((p) => p.value);
  if (typeof refLow === "number" && Number.isFinite(refLow)) {
    values.push(refLow);
  }
  if (typeof refHigh === "number" && Number.isFinite(refHigh)) {
    values.push(refHigh);
  }

  const scaleY = computeScaleY(Math.min(...values), Math.max(...values));
  const usableWidth = VIEWBOX_WIDTH - PADDING_X * 2;
  const coords = ordered.map((point, index) => {
    const x =
      ordered.length === 1
        ? VIEWBOX_WIDTH / 2
        : PADDING_X + (index / (ordered.length - 1)) * usableWidth;
    const y = scaleY(point.value);
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  });

  const hasBand =
    typeof refLow === "number" &&
    Number.isFinite(refLow) &&
    typeof refHigh === "number" &&
    Number.isFinite(refHigh) &&
    refHigh >= refLow;

  const refBand = hasBand
    ? {
        y: Number(scaleY(refHigh).toFixed(2)),
        height: Number(Math.max(1, scaleY(refLow) - scaleY(refHigh)).toFixed(2)),
      }
    : null;

  return {
    polylinePoints: coords.map((coord) => `${coord.x},${coord.y}`).join(" "),
    lastPoint: coords[coords.length - 1] ?? null,
    refBand,
  };
}

export const TrendSparkline: React.FC<TrendSparklineProps> = ({
  points,
  label,
  status,
  refLow = null,
  refHigh = null,
  className,
}) => {
  const { t } = useTranslation("dashboard");
  const strokeColor = STATUS_STROKE_COLOR[status];
  const { polylinePoints, lastPoint, refBand } = computeGeometry(points, refLow, refHigh);
  const statusLabel = t(`profiles.status.${status}`);
  const ariaLabel = t("profiles.sparklineAria", {
    label,
    count: points.length,
    status: statusLabel,
  });

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
      className={cn("w-24 h-8 shrink-0 overflow-visible", className)}
    >
      {refBand && (
        <rect
          x={0}
          y={refBand.y}
          width={VIEWBOX_WIDTH}
          height={refBand.height}
          rx={2}
          fill={CHART_COLORS.referenceFill}
          fillOpacity={0.1}
        />
      )}
      {points.length === 0 && (
        <line
          x1={PADDING_X}
          y1={VIEWBOX_HEIGHT / 2}
          x2={VIEWBOX_WIDTH - PADDING_X}
          y2={VIEWBOX_HEIGHT / 2}
          stroke={CHART_COLORS.axis}
          strokeWidth={1.5}
          strokeDasharray="3 3"
        />
      )}
      {points.length > 1 && (
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polylinePoints}
        />
      )}
      {lastPoint && (
        <circle
          cx={lastPoint.x}
          cy={lastPoint.y}
          r={3}
          fill={strokeColor}
          stroke={CHART_COLORS.dotStroke}
          strokeWidth={1.25}
        />
      )}
    </svg>
  );
};
