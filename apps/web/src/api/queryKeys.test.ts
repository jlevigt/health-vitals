import { describe, expect, it, spyOn } from "bun:test";
import type { FileListItem, FileStatus } from "@health-vitals/contracts";
import {
  invalidateFileDependentQueries,
  markFilesQueuedInCache,
  removeFilesFromCache,
} from "./queries";
import { createQueryClient } from "./queryClient";
import {
  DEFAULT_STALE_TIME_MS,
  FILES_POLL_INTERVAL_MS,
  hasActiveProcessingFiles,
  queryKeys,
  shouldPollFiles,
} from "./queryKeys";

function fileWithStatus(status: FileStatus): { status: FileStatus } {
  return { status };
}

describe("queryKeys", () => {
  it("produces stable hierarchical keys for files, reports, and dashboard", () => {
    expect(queryKeys.files.all).toEqual(["files"]);
    expect(queryKeys.files.list()).toEqual(["files", "list"]);

    expect(queryKeys.reports.all).toEqual(["reports"]);
    expect(queryKeys.reports.list()).toEqual(["reports", "list"]);
    expect(queryKeys.reports.observations("rep-123")).toEqual([
      "reports",
      "observations",
      "rep-123",
    ]);

    expect(queryKeys.dashboard.all).toEqual(["dashboard"]);
    expect(queryKeys.dashboard.category("all")).toEqual(["dashboard", "all"]);
    expect(queryKeys.dashboard.category("lipid_panel")).toEqual(["dashboard", "lipid_panel"]);
    expect(queryKeys.dashboard.category("glucose_metabolism")).toEqual([
      "dashboard",
      "glucose_metabolism",
    ]);
    expect(queryKeys.dashboard.category("renal_function")).toEqual(["dashboard", "renal_function"]);
    expect(queryKeys.dashboard.category("liver_function")).toEqual(["dashboard", "liver_function"]);
    expect(queryKeys.dashboard.category("hematology")).toEqual(["dashboard", "hematology"]);
  });

  it("produces distinct keys per report and dashboard category", () => {
    expect(queryKeys.reports.observations("rep-1")).not.toEqual(
      queryKeys.reports.observations("rep-2"),
    );
    expect(queryKeys.dashboard.category("lipid_panel")).not.toEqual(
      queryKeys.dashboard.category("renal_function"),
    );
  });
});

describe("hasActiveProcessingFiles and shouldPollFiles", () => {
  it("returns false when files list is undefined or empty", () => {
    expect(hasActiveProcessingFiles(undefined)).toBe(false);
    expect(hasActiveProcessingFiles([])).toBe(false);
    expect(shouldPollFiles(undefined)).toBe(false);
    expect(shouldPollFiles([])).toBe(false);
  });

  it("returns false when all files are idle or terminal", () => {
    const idleFiles = [
      fileWithStatus("CREATED"),
      fileWithStatus("SUCCEEDED"),
      fileWithStatus("FAILED_RETRYABLE"),
      fileWithStatus("FAILED_TERMINAL"),
    ];
    expect(hasActiveProcessingFiles(idleFiles)).toBe(false);
    expect(shouldPollFiles(idleFiles)).toBe(false);
  });

  it("returns polling interval when any file is QUEUED", () => {
    const files = [fileWithStatus("SUCCEEDED"), fileWithStatus("QUEUED")];
    expect(hasActiveProcessingFiles(files)).toBe(true);
    expect(shouldPollFiles(files)).toBe(FILES_POLL_INTERVAL_MS);
  });

  it("returns polling interval when any file is PROCESSING", () => {
    const files = [fileWithStatus("FAILED_TERMINAL"), fileWithStatus("PROCESSING")];
    expect(hasActiveProcessingFiles(files)).toBe(true);
    expect(shouldPollFiles(files)).toBe(FILES_POLL_INTERVAL_MS);
  });
});

describe("createQueryClient", () => {
  it("configures expected default query options", () => {
    const client = createQueryClient();
    const defaults = client.getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(DEFAULT_STALE_TIME_MS);
    expect(defaults?.retry).toBe(1);
    expect(defaults?.refetchOnWindowFocus).toBe(false);
  });
});

describe("invalidateFileDependentQueries", () => {
  it("invalidates files, reports, and dashboard query prefixes", async () => {
    const client = createQueryClient();
    const invalidateSpy = spyOn(client, "invalidateQueries");

    await invalidateFileDependentQueries(client);

    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.files.all });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.reports.all });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.dashboard.all });
  });
});

describe("file cache updaters for bulk actions", () => {
  const baseFiles: FileListItem[] = [
    {
      id: "file-1",
      filename: "a.pdf",
      status: "SUCCEEDED",
      created_at: "2026-10-01T10:00:00.000Z",
      processed_at: "2026-10-01T10:01:00.000Z",
    },
    {
      id: "file-2",
      filename: "b.pdf",
      status: "FAILED_TERMINAL",
      created_at: "2026-10-02T10:00:00.000Z",
      processed_at: null,
    },
  ];

  it("removes deleted file IDs from cached list", () => {
    expect(removeFilesFromCache(undefined, ["file-1"])).toBeUndefined();
    expect(removeFilesFromCache(baseFiles, [])).toBe(baseFiles);
    expect(removeFilesFromCache(baseFiles, ["file-1"])).toEqual([baseFiles[1]]);
  });

  it("marks queued file IDs as QUEUED so polling starts automatically", () => {
    expect(markFilesQueuedInCache(undefined, ["file-1"])).toBeUndefined();
    expect(markFilesQueuedInCache(baseFiles, [])).toBe(baseFiles);

    const updated = markFilesQueuedInCache(baseFiles, ["file-1"]);
    expect(updated?.[0]).toEqual({
      ...baseFiles[0],
      status: "QUEUED",
      processed_at: null,
    });
    expect(updated?.[1]).toEqual(baseFiles[1]);
    expect(shouldPollFiles(updated)).toBe(FILES_POLL_INTERVAL_MS);
  });
});
