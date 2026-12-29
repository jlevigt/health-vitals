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
  ShieldCheck,
} from "lucide-react";
import type React from "react";
import { useTranslation } from "react-i18next";
import { formatFallbackBiomarkerName } from "@/components/TrendChart";
import { TrendSparkline } from "@/components/TrendSparkline";
import { Badge, type BadgeTone } from "@/components/ui";
import {
  type ClassifiedBiomarker,
  type ClinicalStatus,
  getClinicalStatusTone,
  type HealthProfileGroup,
  type HealthProfileId,
  type ProfileOverallStatus,
} from "@/pages/dashboard/healthProfiles";
import { cn } from "@/utils/cn";
import { formatNumericValue, formatReferenceRange } from "@/utils/formatters";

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

function getOverallBadgeConfig(group: HealthProfileGroup): {
  tone: BadgeTone;
  Icon: LucideIcon;
} {
  if (group.overallStatus === "attention") {
    return {
      tone: group.counts.high > 0 ? "error" : "warning",
      Icon: AlertTriangle,
    };
  }
  const map: Record<ProfileOverallStatus, { tone: BadgeTone; Icon: LucideIcon }> = {
    normal: { tone: "success", Icon: CheckCircle2 },
    attention: { tone: "error", Icon: AlertTriangle },
    unknown: { tone: "neutral", Icon: HelpCircle },
  };
  return map[group.overallStatus];
}

interface ProfileBiomarkerRowProps {
  biomarker: ClassifiedBiomarker;
  onSelect?: (series: TrendSeries) => void;
}

const ProfileBiomarkerRow: React.FC<ProfileBiomarkerRowProps> = ({ biomarker, onSelect }) => {
  const { t } = useTranslation("dashboard");
  const { series, latestPoint, refLow, refHigh, status } = biomarker;
  const displayName = t(`biomarkers.${series.canonical_name}`, {
    defaultValue: formatFallbackBiomarkerName(series.canonical_name),
  });
  const refText = formatReferenceRange(refLow, refHigh, {
    prefix: "Ref: ",
    unit: series.unit,
    emptyFallback: null,
  });
  const tone = getClinicalStatusTone(status);
  const StatusIcon = STATUS_ICONS[status];
  const statusLabel = t(`profiles.status.${status}`);

  const rowContent = (
    <>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-sm text-on-surface truncate">{displayName}</p>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm font-bold text-on-surface tabular-nums">
            {latestPoint ? formatNumericValue(latestPoint.value) : "—"}
            {series.unit && (
              <span className="ml-1 text-caption font-medium text-on-surface-variant">
                {series.unit}
              </span>
            )}
          </span>
          {refText && (
            <span className="text-caption text-on-surface-variant tabular-nums">{refText}</span>
          )}
        </div>
      </div>

      <TrendSparkline
        points={series.points}
        label={displayName}
        status={status}
        refLow={refLow}
        refHigh={refHigh}
      />

      <Badge
        tone={tone}
        icon={<StatusIcon className="w-3 h-3 shrink-0" aria-hidden="true" />}
        className="shrink-0"
      >
        {statusLabel}
      </Badge>
    </>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(series)}
        className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-surface/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30"
      >
        {rowContent}
      </button>
    );
  }

  return <div className="w-full px-4 py-3 flex items-center gap-3">{rowContent}</div>;
};

export interface HealthProfileCardProps {
  group: HealthProfileGroup;
  onSelectSeries?: (series: TrendSeries) => void;
  className?: string;
}

export const HealthProfileCard: React.FC<HealthProfileCardProps> = ({
  group,
  onSelectSeries,
  className,
}) => {
  const { t } = useTranslation("dashboard");
  const ProfileIcon = PROFILE_ICONS[group.id];
  const { tone: overallTone, Icon: OverallIcon } = getOverallBadgeConfig(group);
  const outOfRangeCount = group.counts.low + group.counts.high;
  const overallLabel =
    group.overallStatus === "attention"
      ? t("profiles.summary.needsAttention", { count: outOfRangeCount })
      : group.overallStatus === "normal"
        ? t("profiles.summary.allInRange")
        : t("profiles.summary.noReference");

  return (
    <section
      aria-labelledby={`profile-heading-${group.id}`}
      className={cn(
        "bg-surface-elevated rounded-2xl border border-outline-variant shadow-card overflow-hidden flex flex-col",
        className,
      )}
    >
      <header className="px-4 py-3.5 border-b border-outline-variant bg-surface/50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary-soft border border-primary-container text-primary flex items-center justify-center shrink-0">
            <ProfileIcon className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id={`profile-heading-${group.id}`}
              className="font-display text-sm font-bold text-on-surface truncate"
            >
              {t(`profiles.groups.${group.id}`)}
            </h3>
            <p className="text-caption text-on-surface-variant tabular-nums">
              {t("profiles.biomarkerCount", { count: group.counts.total })}
            </p>
          </div>
        </div>

        <Badge
          tone={overallTone}
          icon={<OverallIcon className="w-3 h-3 shrink-0" aria-hidden="true" />}
        >
          {overallLabel}
        </Badge>
      </header>

      <div className="divide-y divide-outline-variant/70">
        {group.biomarkers.map((biomarker) => (
          <ProfileBiomarkerRow
            key={biomarker.series.canonical_name}
            biomarker={biomarker}
            onSelect={onSelectSeries}
          />
        ))}
      </div>
    </section>
  );
};
