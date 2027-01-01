import type { DashboardCategory, FileListItem, TrendSeries } from "@health-vitals/contracts";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FolderUp,
  RefreshCw,
  Search,
  TrendingUp,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useDashboardQuery, useFilesQuery } from "@/api/queries";
import { ChartFocusModal } from "@/components/ChartFocusModal";
import { evaluatePointStatus, formatFallbackBiomarkerName } from "@/components/TrendChart";
import { Button, buttonVariants } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getLocalizedApiError } from "@/utils/errors";
import { BiomarkerSelectorModal } from "./BiomarkerSelectorModal";
import {
  type BiomarkerStatusFilter,
  filterDashboardSeries,
  loadHiddenBiomarkers,
  saveHiddenBiomarkers,
  setProfileBiomarkersVisibility,
  toggleBiomarkerVisibility,
} from "./biomarkerSelection";
import { WorkbenchDetailPane } from "./WorkbenchDetailPane";
import { WorkbenchIndexPane } from "./WorkbenchIndexPane";

const CATEGORIES: readonly DashboardCategory[] = [
  "all",
  "lipid_panel",
  "glucose_metabolism",
  "renal_function",
  "liver_function",
  "hematology",
];

const SKELETON_ROWS = ["wb-sk-1", "wb-sk-2", "wb-sk-3", "wb-sk-4", "wb-sk-5"] as const;

interface PanelSummary {
  tracked: number;
  inRange: number;
  outOfRange: number;
}

function summarizePanel(seriesList: readonly TrendSeries[]): PanelSummary {
  let inRange = 0;
  let outOfRange = 0;

  for (const series of seriesList) {
    const latest = series.points[series.points.length - 1];
    if (!latest) {
      continue;
    }
    const status = evaluatePointStatus(latest.value, latest.reference_low, latest.reference_high);
    if (status === "normal") {
      inRange += 1;
    } else if (status === "high" || status === "low") {
      outOfRange += 1;
    }
  }

  return {
    tracked: seriesList.length,
    inRange,
    outOfRange,
  };
}

function pickDefaultSelectedSeries(seriesList: readonly TrendSeries[]): string | null {
  if (seriesList.length === 0) {
    return null;
  }
  const flagged = seriesList.find((series) => {
    const latest = series.points[series.points.length - 1];
    if (!latest) {
      return false;
    }
    const status = evaluatePointStatus(latest.value, latest.reference_low, latest.reference_high);
    return status === "high" || status === "low";
  });
  return (flagged ?? seriesList[0]).canonical_name;
}

export interface DashboardContentProps {
  loading: boolean;
  hasError: boolean;
  errorMessage?: string;
  isRetrying: boolean;
  data: TrendSeries[];
  totalCount?: number;
  files?: readonly FileListItem[];
  selectedCanonicalName?: string | null;
  hiddenInCurrentView?: number;
  statusFilter?: BiomarkerStatusFilter;
  searchQuery?: string;
  onSelectBiomarker?: (canonicalName: string) => void;
  onStatusFilterChange?: (filter: BiomarkerStatusFilter) => void;
  onSearchChange?: (query: string) => void;
  onOpenSelector?: () => void;
  onResetFilters?: () => void;
  onRetry: () => void;
  onExpandSeries: (series: TrendSeries) => void;
}

export const DashboardContent: React.FC<DashboardContentProps> = ({
  loading,
  hasError,
  errorMessage,
  isRetrying,
  data,
  totalCount,
  files = [],
  selectedCanonicalName,
  hiddenInCurrentView = 0,
  statusFilter = "all",
  searchQuery = "",
  onSelectBiomarker,
  onStatusFilterChange,
  onSearchChange,
  onOpenSelector,
  onResetFilters,
  onRetry,
  onExpandSeries,
}) => {
  const { t } = useTranslation("dashboard");
  const getLabel = useCallback(
    (canonicalName: string) =>
      t(`biomarkers.${canonicalName}`, {
        defaultValue: formatFallbackBiomarkerName(canonicalName),
      }),
    [t],
  );

  if (loading) {
    return (
      <div
        role="status"
        aria-label={t("loading")}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4"
      >
        <div className="lg:col-span-4 bg-surface-elevated border border-outline-variant rounded-lg p-4 space-y-3">
          <div className="h-5 w-40 rounded-sm skeleton-shimmer" />
          <div className="h-8 w-full rounded-md skeleton-shimmer" />
          {SKELETON_ROWS.map((key) => (
            <div key={key} className="h-14 w-full rounded-md skeleton-shimmer" />
          ))}
        </div>
        <div className="lg:col-span-8 space-y-4">
          <div className="h-[360px] bg-surface-elevated border border-outline-variant rounded-lg p-4">
            <div className="h-full w-full rounded-md skeleton-shimmer" />
          </div>
          <div className="h-[190px] bg-surface-elevated border border-outline-variant rounded-lg p-4">
            <div className="h-full w-full rounded-md skeleton-shimmer" />
          </div>
        </div>
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="bg-surface-elevated rounded-lg border border-outline-variant p-10 text-center flex flex-col items-center justify-center space-y-4">
        <div className="w-11 h-11 rounded-lg bg-error-container border border-error-border text-error flex items-center justify-center">
          <Activity className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-on-surface">{t("error.title")}</h2>
          <p className="text-sm text-on-surface-variant max-w-md">
            {errorMessage ?? t("error.message")}
          </p>
        </div>
        <Button onClick={onRetry} disabled={isRetrying}>
          <RefreshCw className={cn("w-4 h-4", isRetrying && "animate-spin")} />
          {isRetrying ? t("loading") : t("error.retryCta")}
        </Button>
      </div>
    );
  }

  if (data.length > 0) {
    const activeSeries =
      data.find((item) => item.canonical_name === selectedCanonicalName) ??
      data.find((item) => item.canonical_name === pickDefaultSelectedSeries(data)) ??
      data[0];

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <WorkbenchIndexPane
          seriesList={data}
          totalCount={totalCount ?? data.length}
          selectedCanonicalName={activeSeries.canonical_name}
          hiddenInCurrentView={hiddenInCurrentView}
          statusFilter={statusFilter}
          searchQuery={searchQuery}
          getLabel={getLabel}
          onSelectBiomarker={(name) => onSelectBiomarker?.(name)}
          onStatusFilterChange={(filter) => onStatusFilterChange?.(filter)}
          onSearchChange={(query) => onSearchChange?.(query)}
          onOpenSelector={() => onOpenSelector?.()}
        />

        <WorkbenchDetailPane
          series={activeSeries}
          label={getLabel(activeSeries.canonical_name)}
          files={files}
          onExpandSeries={onExpandSeries}
        />
      </div>
    );
  }

  if ((totalCount ?? 0) > 0 && onResetFilters) {
    return (
      <div className="bg-surface-elevated rounded-lg border border-outline-variant p-12 text-center flex flex-col items-center justify-center space-y-4">
        <div className="w-11 h-11 rounded-lg bg-surface-variant border border-outline-variant text-on-surface-variant flex items-center justify-center">
          <Search className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-on-surface">
            {t("filteredEmpty.title")}
          </h2>
          <p className="text-sm text-on-surface-variant max-w-md">{t("filteredEmpty.subtitle")}</p>
        </div>
        <Button variant="secondary" onClick={onResetFilters}>
          {t("filteredEmpty.resetCta")}
        </Button>
      </div>
    );
  }

  return (
    <div className="bg-surface-elevated rounded-lg border border-outline-variant p-12 text-center flex flex-col items-center justify-center space-y-4">
      <div className="w-11 h-11 rounded-lg bg-primary-soft border border-primary-container text-primary flex items-center justify-center">
        <Activity className="w-5 h-5" />
      </div>
      <div className="space-y-1">
        <h2 className="font-display text-lg font-bold text-on-surface">{t("empty.title")}</h2>
        <p className="text-sm text-on-surface-variant max-w-md">{t("empty.subtitle")}</p>
      </div>
      <Link to="/files" className={buttonVariants()}>
        <FolderUp className="w-4 h-4" />
        {t("empty.uploadCta")}
      </Link>
    </div>
  );
};

export const DashboardPage: React.FC = () => {
  const { t } = useTranslation("dashboard");
  const [category, setCategory] = useState<DashboardCategory>("all");
  const [statusFilter, setStatusFilter] = useState<BiomarkerStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [hiddenBiomarkers, setHiddenBiomarkers] = useState<Set<string>>(() =>
    loadHiddenBiomarkers(),
  );
  const [selectedCanonicalName, setSelectedCanonicalName] = useState<string | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [focusedSeries, setFocusedSeries] = useState<TrendSeries | null>(null);

  const dashboardQuery = useDashboardQuery(category);
  const filesQuery = useFilesQuery();
  const data = dashboardQuery.data ?? [];
  const files = filesQuery.data ?? [];
  const loading = dashboardQuery.isPending;
  const hasError = dashboardQuery.isError;
  const isRetrying = dashboardQuery.isFetching;

  const getBiomarkerLabel = useCallback(
    (canonicalName: string) =>
      t(`biomarkers.${canonicalName}`, {
        defaultValue: formatFallbackBiomarkerName(canonicalName),
      }),
    [t],
  );

  const filteredData = useMemo(
    () =>
      filterDashboardSeries(data, {
        hiddenBiomarkers,
        statusFilter,
        searchQuery,
        getLabel: getBiomarkerLabel,
      }),
    [data, hiddenBiomarkers, statusFilter, searchQuery, getBiomarkerLabel],
  );

  useEffect(() => {
    if (filteredData.length === 0) {
      setSelectedCanonicalName(null);
      return;
    }
    const stillVisible =
      selectedCanonicalName &&
      filteredData.some((series) => series.canonical_name === selectedCanonicalName);
    if (!stillVisible) {
      setSelectedCanonicalName(pickDefaultSelectedSeries(filteredData));
    }
  }, [filteredData, selectedCanonicalName]);

  const hiddenInCurrentView = useMemo(
    () => data.filter((series) => hiddenBiomarkers.has(series.canonical_name)).length,
    [data, hiddenBiomarkers],
  );

  const updateHiddenBiomarkers = useCallback((updater: (prev: Set<string>) => Set<string>) => {
    setHiddenBiomarkers((prev) => {
      const next = updater(prev);
      saveHiddenBiomarkers(next);
      return next;
    });
  }, []);

  const handleCategoryChange = (nextCategory: DashboardCategory) => {
    setCategory(nextCategory);
    setFocusedSeries(null);
  };

  const handleResetFilters = () => {
    setStatusFilter("all");
    setSearchQuery("");
    updateHiddenBiomarkers(() => new Set());
  };

  const summary = useMemo(() => summarizePanel(filteredData), [filteredData]);

  return (
    <div className="flex flex-col space-y-4 pb-4">
      {/* Compact Workbench Header + Summary Pills */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
            {t("title")}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">{t("subtitle")}</p>
        </div>

        {!loading && !hasError && filteredData.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-elevated border border-outline-variant text-xs">
              <TrendingUp className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="text-on-surface-variant">{t("summary.trackedBiomarkers")}</span>
              <span className="font-mono font-bold text-on-surface tabular-nums">
                {summary.tracked}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-success-container border border-success-border text-xs">
              <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
              <span className="text-on-success-container">{t("summary.inRange")}</span>
              <span className="font-mono font-bold text-on-success-container tabular-nums">
                {summary.inRange}
              </span>
            </div>

            <div
              className={cn(
                "inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs",
                summary.outOfRange > 0
                  ? "bg-error-container border-error-border"
                  : "bg-surface-elevated border-outline-variant",
              )}
            >
              <AlertTriangle
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  summary.outOfRange > 0 ? "text-error" : "text-on-surface-variant",
                )}
              />
              <span
                className={
                  summary.outOfRange > 0 ? "text-on-error-container" : "text-on-surface-variant"
                }
              >
                {t("summary.outOfRange")}
              </span>
              <span
                className={cn(
                  "font-mono font-bold tabular-nums",
                  summary.outOfRange > 0 ? "text-on-error-container" : "text-on-surface-variant",
                )}
              >
                {summary.outOfRange}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Category Filter Tabs */}
      <div
        role="tablist"
        aria-label={t("title")}
        className="inline-flex flex-wrap p-0.5 bg-surface-elevated border border-outline-variant rounded-md self-start"
      >
        {CATEGORIES.map((catId) => {
          const isActive = category === catId;
          return (
            <button
              key={catId}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleCategoryChange(catId)}
              className={cn(
                "px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                isActive
                  ? "bg-primary-soft text-on-primary-container"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-variant",
              )}
            >
              {t(`categories.${catId}`)}
            </button>
          );
        })}
      </div>

      {/* Split-Pane Biomarker Workbench */}
      <DashboardContent
        loading={loading}
        hasError={hasError}
        errorMessage={
          hasError ? getLocalizedApiError(dashboardQuery.error, t, "error.message") : undefined
        }
        isRetrying={isRetrying}
        data={filteredData}
        totalCount={data.length}
        files={files}
        selectedCanonicalName={selectedCanonicalName}
        hiddenInCurrentView={hiddenInCurrentView}
        statusFilter={statusFilter}
        searchQuery={searchQuery}
        onSelectBiomarker={setSelectedCanonicalName}
        onStatusFilterChange={setStatusFilter}
        onSearchChange={setSearchQuery}
        onOpenSelector={() => setSelectorOpen(true)}
        onResetFilters={handleResetFilters}
        onRetry={() => void dashboardQuery.refetch()}
        onExpandSeries={setFocusedSeries}
      />

      <BiomarkerSelectorModal
        open={selectorOpen}
        seriesList={data}
        hiddenBiomarkers={hiddenBiomarkers}
        getLabel={getBiomarkerLabel}
        onToggleBiomarker={(name) =>
          updateHiddenBiomarkers((prev) => toggleBiomarkerVisibility(prev, name))
        }
        onSetProfileVisibility={(names, visible) =>
          updateHiddenBiomarkers((prev) => setProfileBiomarkersVisibility(prev, names, visible))
        }
        onResetAll={() => updateHiddenBiomarkers(() => new Set())}
        onClose={() => setSelectorOpen(false)}
      />

      <ChartFocusModal series={focusedSeries} onClose={() => setFocusedSeries(null)} />
    </div>
  );
};
