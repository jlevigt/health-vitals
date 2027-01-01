import type { TrendSeries } from "@health-vitals/contracts";
import { classifyBiomarker, normalizeBiomarkerToken } from "./healthProfiles";

export type BiomarkerStatusFilter = "all" | "normal" | "attention";

export const HIDDEN_BIOMARKERS_STORAGE_KEY = "hv_dashboard_hidden_biomarkers";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadHiddenBiomarkers(storage?: StorageLike | null): Set<string> {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) {
    return new Set();
  }

  try {
    const raw = target.getItem(HIDDEN_BIOMARKERS_STORAGE_KEY);
    if (!raw) {
      return new Set();
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return new Set();
    }
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

export function saveHiddenBiomarkers(
  hidden: ReadonlySet<string>,
  storage?: StorageLike | null,
): void {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) {
    return;
  }

  try {
    const sorted = Array.from(hidden).sort((a, b) => a.localeCompare(b));
    target.setItem(HIDDEN_BIOMARKERS_STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota / privacy-mode failures cleanly.
  }
}

export function toggleBiomarkerVisibility(
  hidden: ReadonlySet<string>,
  canonicalName: string,
): Set<string> {
  const next = new Set(hidden);
  if (next.has(canonicalName)) {
    next.delete(canonicalName);
  } else {
    next.add(canonicalName);
  }
  return next;
}

export function setProfileBiomarkersVisibility(
  hidden: ReadonlySet<string>,
  canonicalNames: readonly string[],
  visible: boolean,
): Set<string> {
  const next = new Set(hidden);
  for (const name of canonicalNames) {
    if (visible) {
      next.delete(name);
    } else {
      next.add(name);
    }
  }
  return next;
}

export interface FilterDashboardSeriesOptions {
  hiddenBiomarkers: ReadonlySet<string>;
  statusFilter: BiomarkerStatusFilter;
  searchQuery: string;
  getLabel?: (canonicalName: string) => string;
}

function matchesStatusFilter(series: TrendSeries, statusFilter: BiomarkerStatusFilter): boolean {
  if (statusFilter === "all") {
    return true;
  }
  const status = classifyBiomarker(series).status;
  return statusFilter === "normal" ? status === "normal" : status === "high" || status === "low";
}

function matchesSearchQuery(
  series: TrendSeries,
  queryToken: string,
  getLabel?: (canonicalName: string) => string,
): boolean {
  if (!queryToken) {
    return true;
  }
  const candidates = [
    getLabel ? getLabel(series.canonical_name) : "",
    series.canonical_name,
    series.raw_name ?? "",
  ];
  return candidates.some((candidate) => normalizeBiomarkerToken(candidate).includes(queryToken));
}

export function filterDashboardSeries(
  seriesList: readonly TrendSeries[],
  options: FilterDashboardSeriesOptions,
): TrendSeries[] {
  const queryToken = normalizeBiomarkerToken(options.searchQuery.trim());

  return seriesList.filter(
    (series) =>
      !options.hiddenBiomarkers.has(series.canonical_name) &&
      matchesStatusFilter(series, options.statusFilter) &&
      matchesSearchQuery(series, queryToken, options.getLabel),
  );
}
