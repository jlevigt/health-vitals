import type { DashboardCategory, TrendSeries } from "@health-vitals/contracts";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FolderUp,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import type React from "react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useDashboardQuery } from "@/api/queries";
import { ChartFocusModal } from "@/components/ChartFocusModal";
import { HealthProfileCard } from "@/components/HealthProfileCard";
import {
  evaluatePointStatus,
  formatFallbackBiomarkerName,
  TrendChart,
} from "@/components/TrendChart";
import { Badge, Button, buttonVariants } from "@/components/ui";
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
import { groupBiomarkersByProfile } from "./healthProfiles";

const CATEGORIES: readonly DashboardCategory[] = [
  "all",
  "lipid_panel",
  "glucose_metabolism",
  "renal_function",
  "liver_function",
  "hematology",
];

const SKELETON_KEYS = ["sk-1", "sk-2", "sk-3", "sk-4", "sk-5", "sk-6"] as const;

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

export interface DashboardContentProps {
  loading: boolean;
  hasError: boolean;
  errorMessage?: string;
  isRetrying: boolean;
  data: TrendSeries[];
  totalCount?: number;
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
  onResetFilters,
  onRetry,
  onExpandSeries,
}) => {
  const { t } = useTranslation("dashboard");
  const profileGroups = useMemo(() => groupBiomarkersByProfile(data), [data]);

  if (loading) {
    return (
      <div
        role="status"
        aria-label={t("loading")}
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
      >
        {SKELETON_KEYS.map((key) => (
          <div
            key={key}
            className="h-[270px] bg-surface-elevated p-5 rounded-2xl border border-outline-variant flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="h-4 w-32 rounded-md skeleton-shimmer" />
                <div className="h-5 w-16 rounded-full skeleton-shimmer" />
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <div className="h-7 w-24 rounded-md skeleton-shimmer" />
                <div className="h-3.5 w-28 rounded-md skeleton-shimmer" />
              </div>
            </div>
            <div className="h-[145px] w-full rounded-xl skeleton-shimmer" />
          </div>
        ))}
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="bg-surface-elevated rounded-2xl border border-outline-variant p-10 text-center flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-error-container border border-error-border text-error flex items-center justify-center">
          <Activity className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-on-surface">{t("error.title")}</h2>
          <p className="text-sm text-on-surface-variant max-w-md">
            {errorMessage ?? t("error.message")}
          </p>
        </div>
        <Button onClick={onRetry} disabled={isRetrying}>
          <RefreshCw className={`w-4 h-4 ${isRetrying ? "animate-spin" : ""}`} />
          {isRetrying ? t("loading") : t("error.retryCta")}
        </Button>
      </div>
    );
  }

  if (data.length > 0) {
    return (
      <div className="space-y-6">
        <section aria-labelledby="health-profiles-heading" className="space-y-3">
          <div className="space-y-0.5">
            <h2
              id="health-profiles-heading"
              className="font-display text-base font-bold text-on-surface"
            >
              {t("profiles.title")}
            </h2>
            <p className="text-xs text-on-surface-variant">{t("profiles.subtitle")}</p>
          </div>

          <div
            className={cn("grid grid-cols-1 gap-4", profileGroups.length > 1 && "xl:grid-cols-2")}
          >
            {profileGroups.map((group) => (
              <HealthProfileCard key={group.id} group={group} onSelectSeries={onExpandSeries} />
            ))}
          </div>
        </section>

        <section aria-labelledby="detailed-trends-heading" className="space-y-3">
          <h2
            id="detailed-trends-heading"
            className="font-display text-base font-bold text-on-surface"
          >
            {t("profiles.detailedTrends")}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {data.map((series) => (
              <div key={series.canonical_name} className="h-[270px]">
                <TrendChart series={series} onExpand={() => onExpandSeries(series)} />
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if ((totalCount ?? 0) > 0 && onResetFilters) {
    return (
      <div className="bg-surface-elevated rounded-2xl border border-outline-variant p-12 text-center flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-surface-variant border border-outline-variant text-on-surface-variant flex items-center justify-center">
          <Search className="w-6 h-6" />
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
    <div className="bg-surface-elevated rounded-2xl border border-outline-variant p-12 text-center flex flex-col items-center justify-center space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-primary-soft border border-primary-container text-primary flex items-center justify-center">
        <Activity className="w-6 h-6" />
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
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [focusedSeries, setFocusedSeries] = useState<TrendSeries | null>(null);

  const dashboardQuery = useDashboardQuery(category);
  const data = dashboardQuery.data ?? [];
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
    <div className="flex flex-col space-y-6 pb-6">
      {/* Page Header & Segmented Category Control */}
      <div className="flex flex-col gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-on-surface tracking-tight">
            {t("title")}
          </h1>
          <p className="text-sm text-on-surface-variant">{t("subtitle")}</p>
        </div>

        <div
          role="tablist"
          aria-label={t("title")}
          className="inline-flex flex-wrap p-1 bg-surface-variant border border-outline-variant rounded-xl self-start"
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
                  "px-3 py-1.5 rounded-lg text-xs sm:text-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                  isActive
                    ? "bg-surface-elevated text-primary font-semibold shadow-xs"
                    : "text-on-surface-variant font-medium hover:text-on-surface",
                )}
              >
                {t(`categories.${catId}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Biomarker Filter & Selection Bar */}
      {!loading && !hasError && data.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 bg-surface-variant border border-outline-variant rounded-xl">
              <button
                type="button"
                aria-pressed={statusFilter === "all"}
                onClick={() => setStatusFilter("all")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                  statusFilter === "all"
                    ? "bg-surface-elevated text-on-surface shadow-xs"
                    : "text-on-surface-variant hover:text-on-surface",
                )}
              >
                {t("controls.statusAll")}
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "attention"}
                onClick={() => setStatusFilter("attention")}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                  statusFilter === "attention"
                    ? "bg-error-container text-on-error-container"
                    : "text-on-surface-variant hover:text-on-surface",
                )}
              >
                {t("controls.statusAttention")}
              </button>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectorOpen(true)}
              className="gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t("controls.selectMarkers")}</span>
              {hiddenInCurrentView > 0 && (
                <Badge tone="warning" className="tabular-nums">
                  {t("controls.hiddenBadge", { count: hiddenInCurrentView })}
                </Badge>
              )}
            </Button>
          </div>

          <div className="relative w-full md:w-72">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              aria-label={t("controls.searchLabel")}
              placeholder={t("controls.searchPlaceholder")}
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-outline-variant bg-surface-elevated text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            />
          </div>
        </div>
      )}

      {/* Compact Panel Summary Strip */}
      {!loading && !hasError && filteredData.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-surface-elevated rounded-xl border border-outline-variant px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-primary-soft border border-primary-container flex items-center justify-center text-primary">
                <TrendingUp className="w-4 h-4" />
              </div>
              <span className="text-xs font-medium text-on-surface-variant">
                {t("summary.trackedBiomarkers")}
              </span>
            </div>
            <span className="text-lg font-bold text-on-surface tabular-nums">
              {summary.tracked}
            </span>
          </div>

          <div className="bg-surface-elevated rounded-xl border border-outline-variant px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-success-container border border-success-border flex items-center justify-center text-success">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <span className="text-xs font-medium text-on-surface-variant">
                {t("summary.inRange")}
              </span>
            </div>
            <span className="text-lg font-bold text-on-success-container tabular-nums">
              {summary.inRange}
            </span>
          </div>

          <div className="bg-surface-elevated rounded-xl border border-outline-variant px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  "w-8 h-8 rounded-lg border flex items-center justify-center",
                  summary.outOfRange > 0
                    ? "bg-error-container border-error-border text-error"
                    : "bg-surface-variant border-outline-variant text-on-surface-variant",
                )}
              >
                <AlertTriangle className="w-4 h-4" />
              </div>
              <span className="text-xs font-medium text-on-surface-variant">
                {t("summary.outOfRange")}
              </span>
            </div>
            <span
              className={cn(
                "text-lg font-bold tabular-nums",
                summary.outOfRange > 0 ? "text-on-error-container" : "text-on-surface-variant",
              )}
            >
              {summary.outOfRange}
            </span>
          </div>
        </div>
      )}

      {/* Main Panel Content */}
      <DashboardContent
        loading={loading}
        hasError={hasError}
        errorMessage={
          hasError ? getLocalizedApiError(dashboardQuery.error, t, "error.message") : undefined
        }
        isRetrying={isRetrying}
        data={filteredData}
        totalCount={data.length}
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
