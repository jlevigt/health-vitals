import type { TrendSeries } from "@health-vitals/contracts";
import { Eye, EyeOff, RotateCcw, Search, X } from "lucide-react";
import type React from "react";
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ClinicalStatusBadge } from "@/components/ClinicalStatusBadge";
import { Button, Modal } from "@/components/ui";
import { cn } from "@/utils/cn";
import { setProfileBiomarkersVisibility, toggleBiomarkerVisibility } from "./biomarkerSelection";
import { groupBiomarkersByProfile, normalizeBiomarkerToken } from "./healthProfiles";

export interface BiomarkerSelectorModalProps {
  open: boolean;
  seriesList: readonly TrendSeries[];
  hiddenBiomarkers: ReadonlySet<string>;
  getLabel: (canonicalName: string) => string;
  onApply: (nextHidden: Set<string>) => void;
  onClose: () => void;
}

export const BiomarkerSelectorModal: React.FC<BiomarkerSelectorModalProps> = ({
  open,
  seriesList,
  hiddenBiomarkers,
  getLabel,
  onApply,
  onClose,
}) => {
  const { t } = useTranslation(["dashboard", "common"]);
  const titleId = useId();
  const [draftHidden, setDraftHidden] = useState<Set<string>>(() => new Set(hiddenBiomarkers));
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) {
      setDraftHidden(new Set(hiddenBiomarkers));
      setQuery("");
    }
  }, [open, hiddenBiomarkers]);

  const filteredSeries = useMemo(() => {
    const token = normalizeBiomarkerToken(query.trim());
    if (!token) {
      return seriesList;
    }
    return seriesList.filter((series) => {
      const candidates = [
        getLabel(series.canonical_name),
        series.canonical_name,
        series.raw_name ?? "",
      ];
      return candidates.some((candidate) => normalizeBiomarkerToken(candidate).includes(token));
    });
  }, [seriesList, query, getLabel]);

  const groups = useMemo(() => groupBiomarkersByProfile(filteredSeries), [filteredSeries]);

  const totalCount = seriesList.length;
  const visibleCount = useMemo(
    () => seriesList.filter((s) => !draftHidden.has(s.canonical_name)).length,
    [seriesList, draftHidden],
  );
  const hasHidden = visibleCount < totalCount;

  const handleSave = () => {
    onApply(new Set(draftHidden));
    onClose();
  };

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      size="4xl"
      titleId={titleId}
      closeLabel={t("dashboard:selector.close")}
    >
      <div className="flex flex-col">
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-outline-variant">
          <div className="space-y-1">
            <h2 id={titleId} className="font-display text-lg font-bold text-on-surface">
              {t("dashboard:selector.title")}
            </h2>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              {t("dashboard:selector.subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("dashboard:selector.close")}
            className="p-2 min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-variant cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-outline-variant">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search
                aria-hidden="true"
                className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={t("dashboard:selector.searchPlaceholder")}
                placeholder={t("dashboard:selector.searchPlaceholder")}
                className="w-full pl-8 pr-3 py-1.5 min-h-11 sm:min-h-0 text-xs rounded-md border border-outline-variant bg-surface-elevated text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              />
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                {t("dashboard:selector.visibleCount", { visible: visibleCount, total: totalCount })}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={!hasHidden}
                onClick={() => setDraftHidden(new Set())}
                className="gap-1.5 min-h-11 sm:min-h-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t("dashboard:selector.resetAll")}
              </Button>
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="py-10 text-center text-sm text-on-surface-variant">
              {t("dashboard:selector.noMatches")}
            </div>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => {
                const names = group.biomarkers.map((b) => b.series.canonical_name);
                const groupVisible = names.filter((name) => !draftHidden.has(name)).length;
                const allGroupVisible = groupVisible === names.length;

                return (
                  <section
                    key={group.id}
                    aria-label={t(`dashboard:profiles.groups.${group.id}`)}
                    className="rounded-lg border border-outline-variant bg-surface p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-on-surface">
                          {t(`dashboard:profiles.groups.${group.id}`)}
                        </h3>
                        <span className="font-mono text-xs font-medium text-on-surface-variant tabular-nums">
                          {groupVisible}/{names.length}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftHidden((prev) =>
                              setProfileBiomarkersVisibility(prev, names, true),
                            )
                          }
                          disabled={allGroupVisible}
                          className="inline-flex items-center gap-1 px-2 py-1 min-h-10 sm:min-h-0 rounded-md text-xs font-semibold text-primary hover:bg-primary-soft disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {t("dashboard:selector.showAll")}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftHidden((prev) =>
                              setProfileBiomarkersVisibility(prev, names, false),
                            )
                          }
                          disabled={groupVisible === 0}
                          className="inline-flex items-center gap-1 px-2 py-1 min-h-10 sm:min-h-0 rounded-md text-xs font-semibold text-on-surface-variant hover:bg-surface-variant hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          {t("dashboard:selector.hideAll")}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {group.biomarkers.map((biomarker) => {
                        const name = biomarker.series.canonical_name;
                        const isVisible = !draftHidden.has(name);
                        const label = getLabel(name);

                        return (
                          <label
                            key={name}
                            className={cn(
                              "flex items-center justify-between gap-2.5 px-3 py-2 min-h-11 sm:min-h-0 rounded-lg border transition-colors cursor-pointer",
                              isVisible
                                ? "bg-surface-elevated border-outline-variant text-on-surface"
                                : "bg-surface-variant/60 border-transparent text-on-surface-variant",
                            )}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={isVisible}
                                onChange={() =>
                                  setDraftHidden((prev) => toggleBiomarkerVisibility(prev, name))
                                }
                                className="w-4 h-4 rounded border-outline text-primary accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                              />
                              <span className="text-xs font-semibold truncate">{label}</span>
                            </span>

                            <ClinicalStatusBadge
                              status={biomarker.status}
                              label={t(`dashboard:profiles.status.${biomarker.status}`)}
                            />
                          </label>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 sm:px-6 py-4 border-t border-outline-variant bg-surface">
          <Button variant="secondary" onClick={onClose} className="min-h-11 sm:min-h-0">
            {t("common:actions.cancel")}
          </Button>
          <Button onClick={handleSave} className="min-h-11 sm:min-h-0">
            {t("dashboard:selector.done")}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
