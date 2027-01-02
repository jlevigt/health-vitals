import type { FileListItem, TrendPoint, TrendSeries } from "@health-vitals/contracts";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Info,
  Maximize2,
  RefreshCw,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ClinicalStatusBadge } from "@/components/ClinicalStatusBadge";
import { formatFullDate, TrendChart } from "@/components/TrendChart";
import { Badge, Button } from "@/components/ui";
import {
  formatDeltaValue,
  formatNetChangeValue,
  formatNumericValue,
  formatReferenceRange,
} from "@/utils/formatters";
import { type ClinicalStatus, classifyBiomarker, classifyClinicalStatus } from "./healthProfiles";

export interface WorkbenchDetailPaneProps {
  series: TrendSeries;
  label: string;
  files: readonly FileListItem[];
  onExpandSeries: (series: TrendSeries) => void;
}

interface HistoryRowItem {
  point: TrendPoint;
  previousValue: number | null;
  status: ClinicalStatus;
  refLow: number | null;
  refHigh: number | null;
}

function getActiveOrFailedFiles(files: readonly FileListItem[]): FileListItem[] {
  return files.filter(
    (file) =>
      file.status === "PROCESSING" ||
      file.status === "QUEUED" ||
      file.status === "FAILED_TERMINAL" ||
      file.status === "FAILED_RETRYABLE",
  );
}

const LoincDisclosureBadge: React.FC<{ loincCode: string }> = ({ loincCode }) => {
  const { t } = useTranslation("dashboard");
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 font-mono text-caption text-on-surface-variant hover:text-on-surface hover:border-outline tabular-nums px-2 sm:px-1.5 py-0.5 rounded-sm border border-outline-variant bg-surface-elevated transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <span>LOINC {loincCode}</span>
        <Info aria-hidden="true" className="w-3 h-3 shrink-0" />
      </button>
      {open && (
        <div
          id={popoverId}
          role="note"
          className="absolute left-0 top-full mt-1.5 z-20 w-64 max-w-[calc(100vw-3rem)] rounded-md border border-outline-variant bg-surface-elevated p-2.5 shadow-lg text-xs text-on-surface leading-relaxed"
        >
          {t("workbench.loincTooltip")}
        </div>
      )}
    </div>
  );
};

const ExtractionQueueStrip: React.FC<{ files: readonly FileListItem[] }> = ({ files }) => {
  const { t } = useTranslation("dashboard");
  const activeOrFailed = useMemo(() => getActiveOrFailedFiles(files), [files]);
  const highlights = activeOrFailed.slice(0, 2);
  const extraCount = Math.max(0, activeOrFailed.length - highlights.length);

  return (
    <section className="bg-surface-elevated border border-outline-variant rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 font-semibold text-on-surface shrink-0">
        <RefreshCw className="w-3.5 h-3.5 text-primary" />
        <span>{t("workbench.queueTitle")}</span>
      </div>

      <div className="flex items-center gap-2 flex-1 min-w-0 overflow-x-auto flex-nowrap">
        {highlights.length > 0 ? (
          <>
            {highlights.map((file) => {
              const isFailed =
                file.status === "FAILED_TERMINAL" || file.status === "FAILED_RETRYABLE";
              return (
                <Link
                  key={file.id}
                  to="/files"
                  className="inline-flex items-center gap-2 px-2.5 py-1 min-h-11 sm:min-h-0 rounded-md border border-outline-variant bg-surface-variant hover:border-primary hover:bg-primary-soft transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  {isFailed ? (
                    <AlertCircle className="w-3.5 h-3.5 text-error shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-warning shrink-0" />
                  )}
                  <span className="font-mono text-caption text-on-surface truncate max-w-[200px] xl:max-w-[280px]">
                    {file.filename}
                  </span>
                  <Badge tone={isFailed ? "error" : "warning"}>
                    {isFailed ? t("workbench.queueFailed") : t("workbench.queueProcessing")}
                  </Badge>
                </Link>
              );
            })}
            {extraCount > 0 && (
              <Link
                to="/files"
                className="inline-flex items-center px-2 py-1 min-h-11 sm:min-h-0 rounded-md border border-outline-variant bg-surface-variant font-mono text-caption font-semibold text-primary hover:bg-primary-soft hover:border-primary-container transition-colors shrink-0"
              >
                {t("workbench.queueMore", { count: extraCount })}
              </Link>
            )}
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-on-surface-variant shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
            {t("workbench.queueIdle")}
          </span>
        )}
      </div>

      <Link
        to="/files"
        className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 font-semibold text-primary hover:text-primary-hover shrink-0"
      >
        <span>{t("workbench.queueAllFiles")}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </section>
  );
};

export const WorkbenchDetailPane: React.FC<WorkbenchDetailPaneProps> = ({
  series,
  label,
  files,
  onExpandSeries,
}) => {
  const { t, i18n } = useTranslation("dashboard");
  const locale = i18n.language || "pt-BR";

  const classified = useMemo(() => classifyBiomarker(series), [series]);
  const orderedPoints = useMemo(
    () => [...series.points].sort((a, b) => a.date.localeCompare(b.date)),
    [series.points],
  );
  const historyRows = useMemo<HistoryRowItem[]>(() => {
    const withDeltas = orderedPoints.map((point, idx) => {
      const refLow = point.reference_low ?? classified.refLow;
      const refHigh = point.reference_high ?? classified.refHigh;
      return {
        point,
        previousValue: idx > 0 ? orderedPoints[idx - 1].value : null,
        refLow,
        refHigh,
        status: classifyClinicalStatus(point.value, refLow, refHigh),
      };
    });
    return withDeltas.reverse();
  }, [orderedPoints, classified.refLow, classified.refHigh]);

  const distinctLabsCount = useMemo(() => {
    const labs = new Set<string>();
    for (const point of orderedPoints) {
      if (point.lab_name?.trim()) {
        labs.add(point.lab_name.trim().toLowerCase());
      }
    }
    return labs.size;
  }, [orderedPoints]);

  const latestPoint = orderedPoints.length > 0 ? orderedPoints[orderedPoints.length - 1] : null;
  const prevPoint = orderedPoints.length > 1 ? orderedPoints[orderedPoints.length - 2] : null;
  const netChange = formatNetChangeValue(orderedPoints, locale);
  const refRange = formatReferenceRange(classified.refLow, classified.refHigh, {
    unit: series.unit,
    emptyFallback: t("chart.noReference"),
    locale,
  });

  const sourcePdfHref = latestPoint?.report_id
    ? `/reports?reportId=${encodeURIComponent(latestPoint.report_id)}`
    : "/reports";
  const sourcePdfLabel = latestPoint?.file_name || t("workbench.viewReports");

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <div aria-live="polite" className="sr-only">
        {t("workbench.selectedAnnouncement", {
          label,
          value: latestPoint ? formatNumericValue(latestPoint.value, locale) : "—",
          unit: series.unit || "",
          status: t(`profiles.status.${classified.status}`),
        })}
      </div>

      {/* Module 1: Longitudinal Trend Chart Pane */}
      <section className="bg-surface-elevated border border-outline-variant rounded-lg overflow-hidden">
        <div className="px-4 py-3 bg-surface-variant border-b border-outline-variant flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="detailed-trends-heading"
                className="font-display text-base font-bold text-on-surface"
              >
                {label}
              </h2>
              <Badge tone="neutral">{t(`profiles.groups.${classified.profileId}`)}</Badge>
              {series.loinc_code && <LoincDisclosureBadge loincCode={series.loinc_code} />}
            </div>
            <p className="text-xs text-on-surface-variant">{t("workbench.chartSubtitle")}</p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <div className="flex items-baseline justify-end gap-1.5">
                <span className="font-mono text-2xl font-bold text-on-surface tabular-nums leading-none">
                  {latestPoint ? formatNumericValue(latestPoint.value, locale) : "—"}
                </span>
                {series.unit && (
                  <span className="font-mono text-xs text-on-surface-variant">{series.unit}</span>
                )}
              </div>
              <div className="mt-1 flex items-center justify-end gap-2">
                {latestPoint && prevPoint && (
                  <span className="font-mono text-caption text-on-surface-variant tabular-nums">
                    {formatDeltaValue(latestPoint.value, prevPoint.value, locale)}{" "}
                    {t("workbench.vsPrev")}
                  </span>
                )}
                <ClinicalStatusBadge
                  status={classified.status}
                  label={t(`profiles.status.${classified.status}`)}
                />
              </div>
            </div>

            <Button
              variant="secondary"
              size="icon"
              onClick={() => onExpandSeries(series)}
              aria-label={`${t("chart.expand")}: ${label}`}
              title={t("chart.expand")}
              className="min-w-11 min-h-11 sm:min-w-0 sm:min-h-0"
            >
              <Maximize2 className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="p-3.5 h-[280px] xl:h-[300px]">
          <TrendChart series={series} embedded />
        </div>
      </section>

      {/* Modules 2 & 3: History Table + Reference & Source PDF */}
      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-4 items-start">
        <section className="2xl:col-span-8 bg-surface-elevated border border-outline-variant rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 bg-surface-variant border-b border-outline-variant flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-on-surface">
              {t("chart.historyTitle")}
            </h3>
            <span className="font-mono text-caption text-on-surface-variant tabular-nums">
              {t("chart.pointsCount", { count: historyRows.length })}
            </span>
          </div>

          {/* Mobile Stacked History Rows */}
          <ul className="sm:hidden divide-y divide-outline-variant/70 max-h-[280px] overflow-y-auto">
            {historyRows.map((row) => {
              const deltaText =
                row.previousValue !== null
                  ? formatDeltaValue(row.point.value, row.previousValue, locale)
                  : null;
              const rowRefText = formatReferenceRange(row.refLow, row.refHigh, {
                emptyFallback: null,
                locale,
              });
              const dateText = formatFullDate(row.point.date, locale);

              return (
                <li
                  key={`mob-${row.point.report_id ?? row.point.date}-${row.point.date}-${row.point.value}`}
                  className="px-3.5 py-2.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    {row.point.report_id ? (
                      <Link
                        to={`/reports?reportId=${encodeURIComponent(row.point.report_id)}`}
                        className="inline-flex items-center gap-1 min-h-11 font-mono text-xs font-semibold text-primary hover:underline tabular-nums"
                      >
                        {dateText}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </Link>
                    ) : (
                      <p className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                        {dateText}
                      </p>
                    )}
                    <p className="text-caption text-on-surface-variant truncate">
                      {row.point.lab_name || "—"}
                    </p>
                    {rowRefText && (
                      <p className="font-mono text-caption text-on-surface-variant tabular-nums">
                        {t("chart.referenceColumn")}: {rowRefText}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-on-surface tabular-nums">
                        {formatNumericValue(row.point.value, locale)}
                        {series.unit ? (
                          <span className="ml-0.5 font-normal text-on-surface-variant">
                            {series.unit}
                          </span>
                        ) : null}
                      </span>
                      {deltaText && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-surface-variant border border-outline-variant font-mono text-caption text-on-surface-variant tabular-nums">
                          Δ {deltaText}
                        </span>
                      )}
                    </div>
                    <ClinicalStatusBadge
                      status={row.status}
                      label={t(`profiles.status.${row.status}`)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          <section
            aria-label={t("chart.historyTitle")}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: Required by axe-core scrollable-region-focusable (WCAG 2.1.1) for keyboard access to overflow-x tables
            tabIndex={0}
            className="hidden sm:block max-h-[240px] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30"
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="border-b border-outline-variant bg-surface text-caption font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="px-2.5 xl:px-3 py-2">{t("chart.dateColumn")}</th>
                  <th className="px-2.5 xl:px-3 py-2">{t("workbench.labColumn")}</th>
                  <th className="px-2.5 xl:px-3 py-2 text-right">{t("chart.valueColumn")}</th>
                  <th className="px-2.5 xl:px-3 py-2 text-right">{t("workbench.deltaColumn")}</th>
                  <th className="px-2.5 xl:px-3 py-2 text-right">{t("chart.referenceColumn")}</th>
                  <th className="px-2.5 xl:px-3 py-2 text-right">{t("chart.statusColumn")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/70">
                {historyRows.map((row) => {
                  const dateText = formatFullDate(row.point.date, locale);
                  const rowRefText = formatReferenceRange(row.refLow, row.refHigh, {
                    emptyFallback: "—",
                    locale,
                  });

                  return (
                    <tr
                      key={`${row.point.report_id ?? row.point.date}-${row.point.date}-${row.point.value}`}
                      className="hover:bg-surface-variant/70 transition-colors"
                    >
                      <td className="px-2.5 xl:px-3 py-2 font-mono text-on-surface tabular-nums whitespace-nowrap">
                        {row.point.report_id ? (
                          <Link
                            to={`/reports?reportId=${encodeURIComponent(row.point.report_id)}`}
                            className="inline-flex items-center gap-1 text-primary hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            {dateText}
                          </Link>
                        ) : (
                          dateText
                        )}
                      </td>
                      <td className="px-2.5 xl:px-3 py-2 text-on-surface-variant max-w-[120px] xl:max-w-[150px] truncate">
                        {row.point.lab_name || "—"}
                      </td>
                      <td className="px-2.5 xl:px-3 py-2 text-right font-mono font-semibold text-on-surface tabular-nums whitespace-nowrap">
                        {formatNumericValue(row.point.value, locale)}
                        {series.unit ? (
                          <span className="ml-1 font-normal text-on-surface-variant">
                            {series.unit}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2.5 xl:px-3 py-2 text-right font-mono text-on-surface-variant tabular-nums whitespace-nowrap">
                        {row.previousValue !== null
                          ? formatDeltaValue(row.point.value, row.previousValue, locale)
                          : "—"}
                      </td>
                      <td className="px-2.5 xl:px-3 py-2 text-right font-mono text-on-surface-variant tabular-nums whitespace-nowrap">
                        {rowRefText}
                      </td>
                      <td className="px-2.5 xl:px-3 py-2 text-right whitespace-nowrap">
                        <ClinicalStatusBadge
                          status={row.status}
                          label={t(`profiles.status.${row.status}`)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </section>

        <section className="2xl:col-span-4 bg-surface-elevated border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-on-surface">
              {t("workbench.referenceTitle")}
            </h3>
            <dl className="divide-y divide-outline-variant/70 text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t("chart.referenceRange")}</dt>
                <dd className="font-mono font-semibold text-on-surface tabular-nums text-right">
                  {refRange}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t("workbench.latestLab")}</dt>
                <dd className="font-medium text-on-surface text-right truncate max-w-[150px]">
                  {latestPoint?.lab_name || "—"}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t("workbench.netChange")}</dt>
                <dd className="font-mono font-semibold text-on-surface tabular-nums text-right">
                  {netChange ?? "—"}
                </dd>
              </div>
            </dl>
          </div>

          <Link
            to={sourcePdfHref}
            className="w-full px-3 py-2 min-h-11 sm:min-h-0 rounded-md border border-outline-variant bg-surface-variant hover:bg-primary-soft hover:border-primary-container text-xs font-semibold text-on-surface flex items-center justify-between gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <span className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{sourcePdfLabel}</span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
          </Link>

          <div className="space-y-1 pt-2 border-t border-outline-variant/70 text-caption text-on-surface-variant leading-snug">
            {distinctLabsCount > 1 && <p>{t("workbench.crossLabNote")}</p>}
            <p>{t("workbench.clinicalDisclaimer")}</p>
          </div>
        </section>
      </div>

      {/* Module 4: Live Extraction Queue Strip */}
      <ExtractionQueueStrip files={files} />
    </div>
  );
};
