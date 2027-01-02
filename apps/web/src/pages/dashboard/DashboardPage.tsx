import type { DashboardCategory, FileListItem, TrendSeries } from "@health-vitals/contracts";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderUp,
  ListFilter,
  RefreshCw,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { useDashboardQuery, useFilesQuery } from "@/api/queries";
import { ChartFocusModal } from "@/components/ChartFocusModal";
import { formatFallbackBiomarkerName } from "@/components/TrendChart";
import { Button, buttonVariants, useDialogFocusTrap } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getLocalizedApiError } from "@/utils/errors";
import { BiomarkerSelectorModal } from "./BiomarkerSelectorModal";
import {
  type BiomarkerStatusFilter,
  filterDashboardSeries,
  loadHiddenBiomarkers,
  saveHiddenBiomarkers,
} from "./biomarkerSelection";
import { classifyBiomarker } from "./healthProfiles";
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

const VALID_CATEGORY_SET = new Set<string>(CATEGORIES);
const VALID_STATUS_SET = new Set<string>(["all", "normal", "attention"]);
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
    const { status } = classifyBiomarker(series);
    if (status === "normal") {
      inRange += 1;
    } else if (status === "high" || status === "low") {
      outOfRange += 1;
    }
  }

  return { tracked: seriesList.length, inRange, outOfRange };
}

function pickDefaultSelectedSeries(seriesList: readonly TrendSeries[]): string | null {
  if (seriesList.length === 0) {
    return null;
  }
  const flagged = seriesList.find((series) => {
    const { status } = classifyBiomarker(series);
    return status === "high" || status === "low";
  });
  return (flagged ?? seriesList[0]).canonical_name;
}

function parseCategoryParam(raw: string | null): DashboardCategory {
  if (raw && VALID_CATEGORY_SET.has(raw)) {
    return raw as DashboardCategory;
  }
  return "all";
}

function parseStatusParam(raw: string | null): BiomarkerStatusFilter {
  if (raw && VALID_STATUS_SET.has(raw)) {
    return raw as BiomarkerStatusFilter;
  }
  return "all";
}

interface FilteredEmptyCardProps {
  hiddenInCurrentView: number;
  onResetFilters?: () => void;
  onShowAllHidden?: () => void;
}

const FilteredEmptyCard: React.FC<FilteredEmptyCardProps> = ({
  hiddenInCurrentView,
  onResetFilters,
  onShowAllHidden,
}) => {
  const { t } = useTranslation("dashboard");
  return (
    <div className="bg-surface-elevated rounded-lg border border-outline-variant p-10 text-center flex flex-col items-center justify-center space-y-4">
      <div className="w-11 h-11 rounded-lg bg-surface-variant border border-outline-variant text-on-surface-variant flex items-center justify-center">
        <Search className="w-5 h-5" />
      </div>
      <div className="space-y-1">
        <h2 className="font-display text-lg font-bold text-on-surface">
          {t("filteredEmpty.title")}
        </h2>
        <p className="text-sm text-on-surface-variant max-w-md">{t("filteredEmpty.subtitle")}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onResetFilters && (
          <Button variant="secondary" onClick={onResetFilters} className="min-h-11 sm:min-h-0">
            {t("filteredEmpty.clearSearchCta")}
          </Button>
        )}
        {hiddenInCurrentView > 0 && onShowAllHidden && (
          <Button variant="ghost" onClick={onShowAllHidden} className="min-h-11 sm:min-h-0">
            {t("filteredEmpty.showHiddenCta", { count: hiddenInCurrentView })}
          </Button>
        )}
      </div>
    </div>
  );
};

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
  onShowAllHidden?: () => void;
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
  onShowAllHidden,
  onRetry,
  onExpandSeries,
}) => {
  const { t } = useTranslation("dashboard");
  const [isMobileIndexOpen, setIsMobileIndexOpen] = useState(false);
  const mobileSheetRef = useRef<HTMLDivElement>(null);

  const getLabel = useCallback(
    (canonicalName: string) =>
      t(`biomarkers.${canonicalName}`, {
        defaultValue: formatFallbackBiomarkerName(canonicalName),
      }),
    [t],
  );

  useDialogFocusTrap({
    isOpen: isMobileIndexOpen,
    containerRef: mobileSheetRef,
    onClose: () => setIsMobileIndexOpen(false),
  });

  if (loading) {
    return (
      <div
        role="status"
        aria-label={t("loading")}
        className="grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] gap-4"
      >
        <div className="hidden lg:block bg-surface-elevated border border-outline-variant rounded-lg p-4 space-y-3">
          <div className="h-5 w-40 rounded-sm skeleton-shimmer" />
          <div className="h-8 w-full rounded-md skeleton-shimmer" />
          {SKELETON_ROWS.map((key) => (
            <div key={key} className="h-14 w-full rounded-md skeleton-shimmer" />
          ))}
        </div>
        <div className="space-y-4">
          <div className="h-[380px] bg-surface-elevated border border-outline-variant rounded-lg p-4">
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

  const effectiveTotal = totalCount ?? data.length;
  if (effectiveTotal === 0) {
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
  }

  const activeSeries =
    data.length > 0
      ? (data.find((item) => item.canonical_name === selectedCanonicalName) ??
        data.find((item) => item.canonical_name === pickDefaultSelectedSeries(data)) ??
        data[0])
      : null;
  const activeIndex = activeSeries
    ? data.findIndex((item) => item.canonical_name === activeSeries.canonical_name)
    : -1;

  const handleStepMarker = (delta: -1 | 1) => {
    if (data.length <= 1 || activeIndex === -1) {
      return;
    }
    const nextIndex = (activeIndex + delta + data.length) % data.length;
    onSelectBiomarker?.(data[nextIndex].canonical_name);
  };

  return (
    <div className="space-y-3">
      {/* Mobile Chart-First Biomarker Switcher */}
      <div className="flex lg:hidden items-center justify-between gap-2 bg-surface-elevated border border-outline-variant rounded-lg px-2 py-1">
        <button
          type="button"
          onClick={() => setIsMobileIndexOpen(true)}
          className="inline-flex items-center gap-2 min-w-0 min-h-11 px-2 text-xs font-semibold text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-md"
        >
          <ListFilter className="w-4 h-4 text-primary shrink-0" />
          <span className="truncate">{t("workbench.browseMarkers")}</span>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-surface-variant border border-outline-variant font-mono text-caption font-semibold text-on-surface-variant tabular-nums shrink-0">
            {data.length}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="secondary"
            size="icon"
            onClick={() => handleStepMarker(-1)}
            disabled={data.length <= 1}
            aria-label={t("workbench.prevMarker")}
            className="min-w-11 min-h-11 sm:w-8 sm:h-8"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={() => handleStepMarker(1)}
            disabled={data.length <= 1}
            aria-label={t("workbench.nextMarker")}
            className="min-w-11 min-h-11 sm:w-8 sm:h-8"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Keep WorkbenchIndexPane mounted even when search returns zero results */}
      <div className="grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] gap-4 items-start">
        <div className="hidden lg:block">
          <WorkbenchIndexPane
            seriesList={data}
            totalCount={effectiveTotal}
            selectedCanonicalName={activeSeries?.canonical_name ?? null}
            hiddenInCurrentView={hiddenInCurrentView}
            statusFilter={statusFilter}
            searchQuery={searchQuery}
            getLabel={getLabel}
            onSelectBiomarker={(name) => onSelectBiomarker?.(name)}
            onStatusFilterChange={(filter) => onStatusFilterChange?.(filter)}
            onSearchChange={(query) => onSearchChange?.(query)}
            onOpenSelector={() => onOpenSelector?.()}
            onResetFilters={onResetFilters}
          />
        </div>

        {activeSeries ? (
          <WorkbenchDetailPane
            series={activeSeries}
            label={getLabel(activeSeries.canonical_name)}
            files={files}
            onExpandSeries={onExpandSeries}
          />
        ) : (
          <FilteredEmptyCard
            hiddenInCurrentView={hiddenInCurrentView}
            onResetFilters={onResetFilters}
            onShowAllHidden={onShowAllHidden}
          />
        )}
      </div>

      {/* Mobile Slide-Over Biomarker Index Sheet */}
      {isMobileIndexOpen && (
        <div className="fixed inset-0 z-30 flex lg:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("workbench.closeMarkers")}
            onClick={() => setIsMobileIndexOpen(false)}
            className="fixed inset-0 bg-on-surface/45 backdrop-blur-xs cursor-default"
          />
          <div
            ref={mobileSheetRef}
            role="dialog"
            aria-modal="true"
            aria-label={t("profiles.title")}
            tabIndex={-1}
            className="relative z-10 w-full max-w-[360px] h-full bg-surface-elevated border-r border-outline-variant flex flex-col overflow-hidden outline-none"
          >
            <div className="h-[52px] px-3.5 border-b border-outline-variant bg-surface-variant flex items-center justify-between shrink-0">
              <span className="font-display text-sm font-bold text-on-surface">
                {t("workbench.browseMarkers")}
              </span>
              <button
                type="button"
                onClick={() => setIsMobileIndexOpen(false)}
                aria-label={t("workbench.closeMarkers")}
                className="p-2 min-w-11 min-h-11 flex items-center justify-center rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <WorkbenchIndexPane
                seriesList={data}
                totalCount={effectiveTotal}
                selectedCanonicalName={activeSeries?.canonical_name ?? null}
                hiddenInCurrentView={hiddenInCurrentView}
                statusFilter={statusFilter}
                searchQuery={searchQuery}
                embeddedInSheet
                getLabel={getLabel}
                onSelectBiomarker={(name) => {
                  onSelectBiomarker?.(name);
                  setIsMobileIndexOpen(false);
                }}
                onStatusFilterChange={(filter) => onStatusFilterChange?.(filter)}
                onSearchChange={(query) => onSearchChange?.(query)}
                onOpenSelector={() => {
                  setIsMobileIndexOpen(false);
                  onOpenSelector?.();
                }}
                onResetFilters={onResetFilters}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const DashboardPage: React.FC = () => {
  const { t } = useTranslation("dashboard");
  const [searchParams, setSearchParams] = useSearchParams();
  const [category, setCategory] = useState<DashboardCategory>(() =>
    parseCategoryParam(searchParams.get("category")),
  );
  const [statusFilter, setStatusFilter] = useState<BiomarkerStatusFilter>(() =>
    parseStatusParam(searchParams.get("status")),
  );
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("q") ?? "");
  const [hiddenBiomarkers, setHiddenBiomarkers] = useState<Set<string>>(() =>
    loadHiddenBiomarkers(),
  );
  const [selectedCanonicalName, setSelectedCanonicalName] = useState<string | null>(() =>
    searchParams.get("marker"),
  );
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [focusedSeries, setFocusedSeries] = useState<TrendSeries | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastWrittenParamsRef = useRef<string>(searchParams.toString());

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

  const visibleInCategory = useMemo(
    () => data.filter((series) => !hiddenBiomarkers.has(series.canonical_name)),
    [data, hiddenBiomarkers],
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

  // Sync local state when searchParams changes externally (Back/Forward or in-app deep links)
  const serializedSearchParams = searchParams.toString();
  useEffect(() => {
    if (serializedSearchParams === lastWrittenParamsRef.current) {
      return;
    }
    lastWrittenParamsRef.current = serializedSearchParams;
    setCategory(parseCategoryParam(searchParams.get("category")));
    setStatusFilter(parseStatusParam(searchParams.get("status")));
    setSearchQuery(searchParams.get("q") ?? "");
    setSelectedCanonicalName(searchParams.get("marker"));
  }, [serializedSearchParams, searchParams]);

  // Sync workbench state to URL query parameters (preserves deep links and refresh state)
  useEffect(() => {
    const next = new URLSearchParams();
    if (category !== "all") {
      next.set("category", category);
    }
    if (statusFilter !== "all") {
      next.set("status", statusFilter);
    }
    if (searchQuery.trim().length > 0) {
      next.set("q", searchQuery);
    }
    if (selectedCanonicalName) {
      next.set("marker", selectedCanonicalName);
    }
    const nextSerialized = next.toString();
    if (nextSerialized !== serializedSearchParams) {
      lastWrittenParamsRef.current = nextSerialized;
      setSearchParams(next, { replace: true });
    }
  }, [
    category,
    statusFilter,
    searchQuery,
    selectedCanonicalName,
    serializedSearchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    if (loading || data.length === 0) {
      return;
    }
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
  }, [loading, data.length, filteredData, selectedCanonicalName]);

  const hiddenInCurrentView = useMemo(
    () => data.filter((series) => hiddenBiomarkers.has(series.canonical_name)).length,
    [data, hiddenBiomarkers],
  );

  const applyHiddenBiomarkers = useCallback((next: Set<string>) => {
    saveHiddenBiomarkers(next);
    setHiddenBiomarkers(next);
  }, []);

  const handleCategoryChange = (nextCategory: DashboardCategory) => {
    setCategory(nextCategory);
    setFocusedSeries(null);
  };

  const handleCategoryKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % CATEGORIES.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + CATEGORIES.length) % CATEGORIES.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = CATEGORIES.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    handleCategoryChange(CATEGORIES[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  // Clearing search & status filter preserves saved hidden-biomarker preferences
  const handleResetFilters = () => {
    setStatusFilter("all");
    setSearchQuery("");
  };

  const handleShowAllHidden = () => {
    applyHiddenBiomarkers(new Set());
  };

  const summary = useMemo(() => summarizePanel(visibleInCategory), [visibleInCategory]);

  return (
    <div className="flex flex-col space-y-2.5 pb-4">
      {/* Compact Workbench Header + Interactive Summary Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-lg sm:text-xl font-bold text-on-surface tracking-tight">
          {t("title")}
        </h1>

        {!loading && !hasError && visibleInCategory.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={statusFilter === "all"}
              onClick={() => setStatusFilter("all")}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 min-h-11 sm:min-h-0 rounded-md border text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                statusFilter === "all"
                  ? "bg-primary-soft border-primary text-on-primary-container font-semibold"
                  : "bg-surface-elevated border-outline-variant text-on-surface-variant hover:bg-surface-variant hover:text-on-surface",
              )}
            >
              <TrendingUp className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>{t("summary.trackedBiomarkers")}</span>
              <span className="font-mono font-bold tabular-nums">{summary.tracked}</span>
            </button>

            <button
              type="button"
              aria-pressed={statusFilter === "normal"}
              onClick={() => setStatusFilter((prev) => (prev === "normal" ? "all" : "normal"))}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 min-h-11 sm:min-h-0 rounded-md border text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/30",
                statusFilter === "normal"
                  ? "bg-success-container border-success text-on-success-container font-semibold"
                  : "bg-surface-elevated border-outline-variant text-on-surface-variant hover:bg-surface-variant hover:text-on-surface",
              )}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
              <span>{t("summary.inRange")}</span>
              <span className="font-mono font-bold tabular-nums">{summary.inRange}</span>
            </button>

            <button
              type="button"
              aria-pressed={statusFilter === "attention"}
              onClick={() =>
                setStatusFilter((prev) => (prev === "attention" ? "all" : "attention"))
              }
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 min-h-11 sm:min-h-0 rounded-md border text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/30",
                statusFilter === "attention"
                  ? "bg-error-container border-error text-on-error-container font-semibold"
                  : "bg-surface-elevated border-outline-variant text-on-surface-variant hover:bg-surface-variant hover:text-on-surface",
              )}
            >
              <AlertTriangle
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  summary.outOfRange > 0 ? "text-error" : "text-on-surface-variant",
                )}
              />
              <span>{t("summary.outOfRange")}</span>
              <span className="font-mono font-bold tabular-nums">{summary.outOfRange}</span>
            </button>
          </div>
        )}
      </div>

      {/* Category Filter Tabs (clean horizontal scroll without thick OS scrollbar) */}
      <div className="relative max-w-full self-start">
        <div
          role="tablist"
          aria-label={t("title")}
          className="inline-flex items-center overflow-x-auto max-w-full p-0.5 pr-6 sm:pr-0.5 bg-surface-elevated border border-outline-variant rounded-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {CATEGORIES.map((catId, index) => {
            const isActive = category === catId;
            return (
              <button
                key={catId}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => handleCategoryChange(catId)}
                onKeyDown={(event) => handleCategoryKeyDown(event, index)}
                className={cn(
                  "px-3 py-1 min-h-11 sm:min-h-0 rounded-sm text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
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
        <div
          aria-hidden="true"
          className="pointer-events-none sm:hidden absolute inset-y-0 right-0 w-7 rounded-r-md bg-gradient-to-l from-surface-elevated to-transparent"
        />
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
        onShowAllHidden={handleShowAllHidden}
        onRetry={() => void dashboardQuery.refetch()}
        onExpandSeries={setFocusedSeries}
      />

      <BiomarkerSelectorModal
        open={selectorOpen}
        seriesList={data}
        hiddenBiomarkers={hiddenBiomarkers}
        getLabel={getBiomarkerLabel}
        onApply={applyHiddenBiomarkers}
        onClose={() => setSelectorOpen(false)}
      />

      <ChartFocusModal series={focusedSeries} onClose={() => setFocusedSeries(null)} />
    </div>
  );
};
