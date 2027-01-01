import type { TrendSeries } from "@health-vitals/contracts";
import { AlertTriangle, CheckCircle2, Eye, EyeOff, RotateCcw, X } from "lucide-react";
import type React from "react";
import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Modal } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getClinicalStatusTone, groupBiomarkersByProfile } from "./healthProfiles";

export interface BiomarkerSelectorModalProps {
  open: boolean;
  seriesList: readonly TrendSeries[];
  hiddenBiomarkers: ReadonlySet<string>;
  getLabel: (canonicalName: string) => string;
  onToggleBiomarker: (canonicalName: string) => void;
  onSetProfileVisibility: (canonicalNames: readonly string[], visible: boolean) => void;
  onResetAll: () => void;
  onClose: () => void;
}

export const BiomarkerSelectorModal: React.FC<BiomarkerSelectorModalProps> = ({
  open,
  seriesList,
  hiddenBiomarkers,
  getLabel,
  onToggleBiomarker,
  onSetProfileVisibility,
  onResetAll,
  onClose,
}) => {
  const { t } = useTranslation("dashboard");
  const titleId = useId();
  const groups = useMemo(() => groupBiomarkersByProfile(seriesList), [seriesList]);

  const totalCount = seriesList.length;
  const visibleCount = useMemo(
    () => seriesList.filter((s) => !hiddenBiomarkers.has(s.canonical_name)).length,
    [seriesList, hiddenBiomarkers],
  );
  const hasHidden = visibleCount < totalCount;

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      size="4xl"
      titleId={titleId}
      closeLabel={t("selector.close")}
    >
      <div className="flex flex-col">
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-outline-variant">
          <div className="space-y-1">
            <h2 id={titleId} className="font-display text-lg font-bold text-on-surface">
              {t("selector.title")}
            </h2>
            <p className="text-xs sm:text-sm text-on-surface-variant">{t("selector.subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("selector.close")}
            className="p-2 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-variant cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-outline-variant">
            <span className="text-xs font-medium text-on-surface-variant tabular-nums">
              {t("selector.visibleCount", { visible: visibleCount, total: totalCount })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!hasHidden}
              onClick={onResetAll}
              className="gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t("selector.resetAll")}
            </Button>
          </div>

          <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
            {groups.map((group) => {
              const names = group.biomarkers.map((b) => b.series.canonical_name);
              const groupVisible = names.filter((name) => !hiddenBiomarkers.has(name)).length;
              const allGroupVisible = groupVisible === names.length;

              return (
                <section
                  key={group.id}
                  aria-label={t(`profiles.groups.${group.id}`)}
                  className="rounded-xl border border-outline-variant bg-surface p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-on-surface">
                        {t(`profiles.groups.${group.id}`)}
                      </h3>
                      <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                        {groupVisible}/{names.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSetProfileVisibility(names, true)}
                        disabled={allGroupVisible}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-primary hover:bg-primary-soft disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {t("selector.showAll")}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetProfileVisibility(names, false)}
                        disabled={groupVisible === 0}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-on-surface-variant hover:bg-surface-variant hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        {t("selector.hideAll")}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.biomarkers.map((biomarker) => {
                      const name = biomarker.series.canonical_name;
                      const isVisible = !hiddenBiomarkers.has(name);
                      const tone = getClinicalStatusTone(biomarker.status);
                      const label = getLabel(name);

                      return (
                        <label
                          key={name}
                          className={cn(
                            "flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border transition-colors cursor-pointer",
                            isVisible
                              ? "bg-surface-elevated border-outline-variant text-on-surface"
                              : "bg-surface-variant/60 border-transparent text-on-surface-variant",
                          )}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isVisible}
                              onChange={() => onToggleBiomarker(name)}
                              className="w-4 h-4 rounded border-outline text-primary accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            />
                            <span className="text-xs font-semibold truncate">{label}</span>
                          </span>

                          <Badge
                            tone={tone}
                            icon={
                              biomarker.status === "normal" ? (
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                              ) : biomarker.status === "high" || biomarker.status === "low" ? (
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                              ) : undefined
                            }
                          >
                            {t(`profiles.status.${biomarker.status}`)}
                          </Badge>
                        </label>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end px-6 py-4 border-t border-outline-variant bg-surface">
          <Button onClick={onClose}>{t("selector.done")}</Button>
        </div>
      </div>
    </Modal>
  );
};
