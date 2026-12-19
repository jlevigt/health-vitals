export const CHART_COLORS = {
  line: "var(--color-primary)",
  grid: "var(--color-chart-grid)",
  axis: "var(--color-chart-axis)",
  tick: "var(--color-chart-tick)",
  cursor: "var(--color-chart-cursor)",
  referenceFill: "var(--color-success)",
  referenceStroke: "var(--color-success)",
  referenceLabel: "var(--color-chart-ref-label)",
  dotStroke: "var(--color-surface-elevated)",
  statusNormal: "var(--color-success)",
  statusOutOfRange: "var(--color-error)",
  statusNeutral: "var(--color-chart-tick)",
} as const;

export const SHOWCASE_COLORS = {
  surface: "var(--color-surface-showcase)",
  glowPrimary: "var(--color-primary)",
  glowAccent: "var(--color-showcase-accent)",
  grid: "var(--color-showcase-grid)",
  line: "var(--color-showcase-line)",
  inRange: "var(--color-showcase-in-range)",
  inRangeLine: "var(--color-showcase-in-range-line)",
  outOfRange: "var(--color-showcase-out-of-range)",
  dotStrokeLight: "var(--color-on-primary)",
} as const;

export type ChartBiomarkerStatus = "normal" | "high" | "low" | "neutral";

export function getStatusChartColor(status: ChartBiomarkerStatus): string {
  if (status === "normal") {
    return CHART_COLORS.statusNormal;
  }
  if (status === "high" || status === "low") {
    return CHART_COLORS.statusOutOfRange;
  }
  return CHART_COLORS.statusNeutral;
}
