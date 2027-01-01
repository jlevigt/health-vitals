import type { DashboardCategory, FileStatus } from "@health-vitals/contracts";

export const DEFAULT_STALE_TIME_MS = 30_000;
export const FILES_POLL_INTERVAL_MS = 3_000;

export const ACTIVE_FILE_STATUSES: ReadonlySet<FileStatus> = new Set<FileStatus>([
  "QUEUED",
  "PROCESSING",
]);

export const queryKeys = {
  files: {
    all: ["files"] as const,
    list: () => [...queryKeys.files.all, "list"] as const,
    paginated: () => [...queryKeys.files.all, "paginated"] as const,
  },
  reports: {
    all: ["reports"] as const,
    list: () => [...queryKeys.reports.all, "list"] as const,
    observations: (reportId: string) =>
      [...queryKeys.reports.all, "observations", reportId] as const,
  },
  dashboard: {
    all: ["dashboard"] as const,
    category: (category: DashboardCategory) => [...queryKeys.dashboard.all, category] as const,
  },
} as const;

export function hasActiveProcessingFiles(
  files: readonly { status: FileStatus }[] | undefined,
): boolean {
  if (!files || files.length === 0) {
    return false;
  }
  return files.some((file) => ACTIVE_FILE_STATUSES.has(file.status));
}

export function shouldPollFiles(
  files: readonly { status: FileStatus }[] | undefined,
): number | false {
  return hasActiveProcessingFiles(files) ? FILES_POLL_INTERVAL_MS : false;
}
