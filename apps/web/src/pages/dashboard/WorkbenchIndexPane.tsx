import type { TrendSeries } from "@health-vitals/contracts";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Droplets,
  FlaskConical,
  HeartPulse,
  HelpCircle,
  Layers,
  type LucideIcon,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import type React from "react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { TrendSparkline } from "@/components/TrendSparkline";
import { Badge } from "@/components/ui";
import { cn } from "@/utils/cn";
import { formatNumericValue, formatReferenceRange } from "@/utils/formatters";
import type { BiomarkerStatusFilter } from "./biomarkerSelection";
import {
  type ClinicalStatus,
  getClinicalStatusTone,
  groupBiomarkersByProfile,
  type HealthProfileId,
} from "./healthProfiles";

const PROFILE_ICONS: Record<HealthProfileId, LucideIcon> = {
  lipid: HeartPulse,
  metabolic: Activity,
  renal: Droplets,
  hepatic: FlaskConical,
  hematology: ShieldCheck,
  other: Layers,
};

const STATUS_ICONS: Record<ClinicalStatus, LucideIcon> = {
  normal: CheckCircle2,
  low: ArrowDown,
  high: ArrowUp,
  unknown: HelpCircle,
};

export interface WorkbenchIndexPaneProps {
  seriesList: readonly TrendSeries[];
  totalCount: number;
  selectedCanonicalName: string | null;
  hiddenInCurrentView: number;
  statusFilter: BiomarkerStatusFilter;
  searchQuery: string;
  getLabel: (canonicalName: string) => string;
  onSelectBiomarker: (canonicalName: string) => void;
  onStatusFilterChange: (filter: BiomarkerStatusFilter) => void;
  onSearchChange: (query: string) => void;
  onOpenSelector: () => void;
}

export const WorkbenchIndexPane: React.FC<WorkbenchIndexPaneProps> = ({
  seriesList,
  totalCount,
  selectedCanonicalName,
  hiddenInCurrentView,
  statusFilter,
  searchQuery,
  getLabel,
  onSelectBiomarker,
  onStatusFilterChange,
  onSearchChange,
  onOpenSelector,
}) => {
  const { t } = useTranslation("dashboard");
  const profileGroups = useMemo(() => groupBiomarkersByProfile(seriesList), [seriesList]);

  return (
    <aside className="lg:col-span-4 bg-surface-elevated border border-outline-variant rounded-lg overflow-hidden flex flex-col lg:max-h-[calc(100vh-190px)]">
      {/* Index Header */}
      <div className="px-3.5 py-3 bg-surface-variant border-b border-outline-variant space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2
              id="health-profiles-heading"
              className="font-display text-sm font-bold text-on-surface truncate"
            >
              {t("profiles.title")}
            </h2>
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-surface-elevated border border-outline-variant font-mono text-caption font-semibold text-on-surface-variant tabular-nums shrink-0">
              {seriesList.length}/{totalCount}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenSelector}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-outline-variant bg-surface-elevated hover:bg-surface text-xs font-semibold text-on-surface transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
            <span>{t("controls.selectMarkers")}</span>
            {hiddenInCurrentView > 0 && (
              <span className="px-1 rounded-sm bg-warning-container text-on-warning-container font-mono text-2xs tabular-nums">
                {hiddenInCurrentView}
              </span>
            )}
          </button>
        </div>

        {/* Search & Status Filter */}
        <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
          <div className="relative flex-1">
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
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-outline-variant bg-surface-elevated text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            />
          </div>

          <div className="inline-flex p-0.5 bg-surface-elevated border border-outline-variant rounded-md self-start">
            <button
              type="button"
              aria-pressed={statusFilter === "all"}
              onClick={() => onStatusFilterChange("all")}
              className={cn(
                "px-2.5 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                statusFilter === "all"
                  ? "bg-primary-soft text-on-primary-container"
                  : "text-on-surface-variant hover:text-on-surface",
              )}
            >
              {t("controls.statusAll")}
            </button>
            <button
              type="button"
              aria-pressed={statusFilter === "attention"}
              onClick={() => onStatusFilterChange("attention")}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                statusFilter === "attention"
                  ? "bg-error-container text-on-error-container"
                  : "text-on-surface-variant hover:text-on-surface",
              )}
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              {t("controls.statusAttention")}
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Profile-Grouped Index */}
      <div className="flex-1 overflow-y-auto divide-y divide-outline-variant">
        {profileGroups.map((group) => {
          const ProfileIcon = PROFILE_ICONS[group.id];
          const groupLabel = t(`profiles.groups.${group.id}`);
          const hasAttention = group.counts.high > 0 || group.counts.low > 0;

          return (
            <section key={group.id} aria-label={groupLabel}>
              <div className="px-3.5 py-2 bg-surface flex items-center justify-between gap-2 border-b border-outline-variant/70">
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
                  const label = getLabel(name);
                  const isSelected = selectedCanonicalName === name;
                  const StatusIcon = STATUS_ICONS[biomarker.status];
                  const statusTone = getClinicalStatusTone(biomarker.status);
                  const refText = formatReferenceRange(biomarker.refLow, biomarker.refHigh, {
                    unit: biomarker.series.unit,
                    emptyFallback: "",
                  });

                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSelectBiomarker(name)}
                      className={cn(
                        "w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 border-l-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30",
                        isSelected
                          ? "bg-primary-soft border-l-primary"
                          : "bg-surface-elevated border-l-transparent hover:bg-surface-variant",
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-on-surface truncate">
                            {label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="font-mono text-xs font-bold text-on-surface tabular-nums">
                            {biomarker.latestPoint
                              ? formatNumericValue(biomarker.latestPoint.value)
                              : "—"}
                            {biomarker.series.unit ? (
                              <span className="ml-1 font-normal text-on-surface-variant">
                                {biomarker.series.unit}
                              </span>
                            ) : null}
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
                          className="w-[76px] h-7"
                        />
                        <Badge tone={statusTone} icon={<StatusIcon className="w-3 h-3 shrink-0" />}>
                          {t(`profiles.status.${biomarker.status}`)}
                        </Badge>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </aside>
  );
};
