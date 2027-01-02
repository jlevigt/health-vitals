import type { TrendSeries } from "@health-vitals/contracts";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Droplets,
  FlaskConical,
  HeartPulse,
  Layers,
  type LucideIcon,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type React from "react";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ClinicalStatusBadge } from "@/components/ClinicalStatusBadge";
import { TrendSparkline } from "@/components/TrendSparkline";
import { cn } from "@/utils/cn";
import { formatNumericValue, formatReferenceRange } from "@/utils/formatters";
import type { BiomarkerStatusFilter } from "./biomarkerSelection";
import {
  type ClassifiedBiomarker,
  groupBiomarkersByProfile,
  type HealthProfileId,
} from "./healthProfiles";

interface IndexBiomarkerRowProps {
  biomarker: ClassifiedBiomarker;
  label: string;
  locale: string;
  position: number;
  total: number;
  isSelected: boolean;
  isTabStop: boolean;
  statusLabel: string;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onSelect: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}

const IndexBiomarkerRow: React.FC<IndexBiomarkerRowProps> = ({
  biomarker,
  label,
  locale,
  position,
  total,
  isSelected,
  isTabStop,
  statusLabel,
  buttonRef,
  onSelect,
  onKeyDown,
}) => {
  const refText = formatReferenceRange(biomarker.refLow, biomarker.refHigh, {
    unit: biomarker.series.unit,
    emptyFallback: "",
    locale,
  });

  return (
    <button
      ref={buttonRef}
      type="button"
      aria-pressed={isSelected}
      tabIndex={isTabStop ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30",
        isSelected
          ? "bg-primary-soft ring-1 ring-inset ring-primary-container"
          : "bg-surface-elevated hover:bg-surface-variant",
      )}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {isSelected && (
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
          )}
          <span className="text-sm font-semibold text-on-surface truncate">{label}</span>
          <span className="sr-only">
            , {position}/{total}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-mono text-xs font-bold text-on-surface tabular-nums">
            {biomarker.latestPoint ? formatNumericValue(biomarker.latestPoint.value, locale) : "—"}
            {biomarker.series.unit && (
              <span className="ml-1 font-normal text-on-surface-variant">
                {biomarker.series.unit}
              </span>
            )}
          </span>
          {refText && (
            <span className="font-mono text-caption text-on-surface-variant tabular-nums truncate">
              {refText}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col items-end gap-1 shrink-0">
        <TrendSparkline
          points={biomarker.series.points}
          label={label}
          status={biomarker.status}
          refLow={biomarker.refLow}
          refHigh={biomarker.refHigh}
          className="w-[68px] h-6"
        />
        <ClinicalStatusBadge status={biomarker.status} label={statusLabel} />
      </div>
    </button>
  );
};

const PROFILE_ICONS: Record<HealthProfileId, LucideIcon> = {
  lipid: HeartPulse,
  metabolic: Activity,
  renal: Droplets,
  hepatic: FlaskConical,
  hematology: ShieldCheck,
  other: Layers,
};

export interface WorkbenchIndexPaneProps {
  seriesList: readonly TrendSeries[];
  totalCount: number;
  selectedCanonicalName: string | null;
  hiddenInCurrentView: number;
  statusFilter: BiomarkerStatusFilter;
  searchQuery: string;
  embeddedInSheet?: boolean;
  getLabel: (canonicalName: string) => string;
  onSelectBiomarker: (canonicalName: string) => void;
  onStatusFilterChange: (filter: BiomarkerStatusFilter) => void;
  onSearchChange: (query: string) => void;
  onOpenSelector: () => void;
  onResetFilters?: () => void;
}

export const WorkbenchIndexPane: React.FC<WorkbenchIndexPaneProps> = ({
  seriesList,
  totalCount,
  selectedCanonicalName,
  hiddenInCurrentView,
  statusFilter,
  searchQuery,
  embeddedInSheet = false,
  getLabel,
  onSelectBiomarker,
  onStatusFilterChange,
  onSearchChange,
  onOpenSelector,
  onResetFilters,
}) => {
  const { t, i18n } = useTranslation("dashboard");
  const locale = i18n.language || "pt-BR";
  const profileGroups = useMemo(() => groupBiomarkersByProfile(seriesList), [seriesList]);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const flatOrder = useMemo(
    () => profileGroups.flatMap((group) => group.biomarkers.map((b) => b.series.canonical_name)),
    [profileGroups],
  );

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, name: string) => {
    const currentIndex = flatOrder.indexOf(name);
    if (currentIndex === -1 || flatOrder.length === 0) {
      return;
    }

    let targetIndex: number | null = null;
    if (event.key === "ArrowDown") {
      targetIndex = (currentIndex + 1) % flatOrder.length;
    } else if (event.key === "ArrowUp") {
      targetIndex = (currentIndex - 1 + flatOrder.length) % flatOrder.length;
    } else if (event.key === "Home") {
      targetIndex = 0;
    } else if (event.key === "End") {
      targetIndex = flatOrder.length - 1;
    }

    if (targetIndex === null) {
      return;
    }
    event.preventDefault();
    const nextName = flatOrder[targetIndex];
    onSelectBiomarker(nextName);
    itemRefs.current.get(nextName)?.focus();
  };

  return (
    <aside
      className={cn(
        "bg-surface-elevated overflow-hidden flex flex-col",
        embeddedInSheet
          ? "h-full border-0 rounded-none"
          : "border border-outline-variant rounded-lg lg:h-[calc(100dvh-168px)] lg:min-h-[540px]",
      )}
    >
      {/* Index Header */}
      <div className="px-3 py-2.5 bg-surface-variant border-b border-outline-variant space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2
            id={embeddedInSheet ? undefined : "health-profiles-heading"}
            className="font-display text-sm font-bold text-on-surface truncate"
          >
            {t("profiles.title")}
          </h2>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-surface-elevated border border-outline-variant font-mono text-caption font-semibold text-on-surface-variant tabular-nums shrink-0">
            {seriesList.length}/{totalCount}
          </span>
        </div>

        {/* Search & Visible Select Markers Trigger */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search
                aria-hidden="true"
                className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                aria-label={t("controls.searchLabel")}
                placeholder={t("controls.searchPlaceholder")}
                className={cn(
                  "w-full pl-8 py-1.5 min-h-11 lg:min-h-0 text-xs rounded-md border border-outline-variant bg-surface-elevated text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                  searchQuery.length > 0 ? "pr-9 lg:pr-7" : "pr-2.5",
                )}
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label={t("controls.clearSearch")}
                  className="absolute right-0 lg:right-1 top-1/2 -translate-y-1/2 min-w-11 min-h-11 lg:min-w-0 lg:min-h-0 flex items-center justify-center lg:p-0.5 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenSelector}
              title={t("controls.selectMarkers")}
              aria-label={t("controls.selectMarkers")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-11 lg:min-h-0 rounded-md border border-outline-variant bg-surface-elevated hover:bg-surface text-xs font-semibold text-on-surface transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>{t("controls.selectMarkersShort")}</span>
              {hiddenInCurrentView > 0 && (
                <span className="px-1 rounded-sm bg-warning-container text-on-warning-container font-mono text-caption tabular-nums">
                  {hiddenInCurrentView}
                  <span className="sr-only">
                    {" "}
                    ({t("controls.hiddenBadge", { count: hiddenInCurrentView })})
                  </span>
                </span>
              )}
            </button>
          </div>

          {statusFilter === "attention" && (
            <button
              type="button"
              onClick={() => onStatusFilterChange("all")}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 min-h-11 lg:min-h-0 rounded-sm bg-error-container border border-error-border text-caption font-semibold text-on-error-container hover:bg-error-container/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/30"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>{t("workbench.clearAttentionFilter")}</span>
              <X className="w-3 h-3 shrink-0" />
            </button>
          )}

          {statusFilter === "normal" && (
            <button
              type="button"
              onClick={() => onStatusFilterChange("all")}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 min-h-11 lg:min-h-0 rounded-sm bg-success-container border border-success-border text-caption font-semibold text-on-success-container hover:bg-success-container/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/30"
            >
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>{t("workbench.clearNormalFilter")}</span>
              <X className="w-3 h-3 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Profile-Grouped Index with Bottom Scroll Fade */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {profileGroups.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <Search className="w-5 h-5 text-on-surface-variant" />
            <p className="text-xs font-semibold text-on-surface">{t("filteredEmpty.title")}</p>
            {onResetFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center px-2 min-h-11 lg:min-h-0 text-xs font-semibold text-primary hover:underline cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              >
                {t("filteredEmpty.clearSearchCta")}
              </button>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-outline-variant pb-5">
            {profileGroups.map((group) => {
              const ProfileIcon = PROFILE_ICONS[group.id];
              const groupLabel = t(`profiles.groups.${group.id}`);
              const hasAttention = group.counts.high > 0 || group.counts.low > 0;

              return (
                <section key={group.id} aria-label={groupLabel}>
                  <div className="px-3 py-1.5 bg-surface flex items-center justify-between gap-2 border-b border-outline-variant/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <ProfileIcon className="w-3.5 h-3.5 text-primary shrink-0" />
                      <h3 className="text-caption font-semibold uppercase tracking-wider text-on-surface-variant truncate">
                        {groupLabel}
                      </h3>
                    </div>
                    <span
                      className={cn(
                        "font-mono text-caption font-medium tabular-nums shrink-0",
                        hasAttention ? "text-on-error-container" : "text-on-surface-variant",
                      )}
                    >
                      {group.counts.total}
                    </span>
                  </div>

                  <div className="divide-y divide-outline-variant/60">
                    {group.biomarkers.map((biomarker) => {
                      const name = biomarker.series.canonical_name;
                      const isSelected = selectedCanonicalName === name;
                      const isTabStop = selectedCanonicalName ? isSelected : flatOrder[0] === name;
                      return (
                        <IndexBiomarkerRow
                          key={name}
                          biomarker={biomarker}
                          label={getLabel(name)}
                          locale={locale}
                          position={flatOrder.indexOf(name) + 1}
                          total={flatOrder.length}
                          isSelected={isSelected}
                          isTabStop={isTabStop}
                          statusLabel={t(`profiles.status.${biomarker.status}`)}
                          buttonRef={(el) => {
                            if (el) {
                              itemRefs.current.set(name, el);
                            } else {
                              itemRefs.current.delete(name);
                            }
                          }}
                          onSelect={() => onSelectBiomarker(name)}
                          onKeyDown={(event) => handleRowKeyDown(event, name)}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-surface-elevated to-transparent"
        />
      </div>
    </aside>
  );
};
