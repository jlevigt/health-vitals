import type {
  BulkDeleteFilesResponse,
  BulkReprocessFilesResponse,
  FileListItem,
} from "@health-vitals/contracts";
import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  invalidateFileDependentQueries,
  useBulkDeleteFilesMutation,
  useBulkReprocessFilesMutation,
  useDeleteFileMutation,
  useFilesInfiniteQuery,
} from "@/api/queries";
import { SortButton } from "@/components/SortButton";
import { UploadModal } from "@/components/UploadModal";
import { Badge, Button, Modal } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getLocalizedApiError } from "@/utils/errors";
import { type FileSortField, type SortDirection, sortFiles } from "@/utils/tableSort";
import {
  BulkActionsBar,
  BulkDeleteModal,
  type BulkFeedback,
  BulkFeedbackBanner,
  BulkReprocessModal,
  partitionFilesForReprocess,
  SelectAllCheckbox,
} from "./BulkFileActions";
import {
  getSelectedVisibleIds,
  getSelectionState,
  pruneSelection,
  toggleFileSelection,
  toggleSelectAll,
} from "./selection";

type FileStatusFilter = "all" | "completed" | "processing" | "failed";

const STATUS_FILTERS: readonly FileStatusFilter[] = ["all", "completed", "processing", "failed"];
const SKELETON_ROWS = ["file-sk-1", "file-sk-2", "file-sk-3", "file-sk-4", "file-sk-5"] as const;
const TABLE_GRID_CLASS = "sm:grid-cols-[32px_minmax(240px,1.5fr)_190px_136px_116px]";

function matchesStatusFilter(status: FileListItem["status"], filter: FileStatusFilter): boolean {
  if (filter === "all") {
    return true;
  }
  if (filter === "completed") {
    return status === "SUCCEEDED";
  }
  if (filter === "processing") {
    return status === "PROCESSING" || status === "QUEUED" || status === "CREATED";
  }
  return status === "FAILED_TERMINAL" || status === "FAILED_RETRYABLE";
}

function formatBulkDeleteFeedback(result: BulkDeleteFilesResponse, t: TFunction): BulkFeedback {
  const deleted = result.deleted_ids.length;
  const notFound = result.not_found_ids.length;
  if (notFound > 0) {
    return {
      tone: "warning",
      message: t("files:bulk.deleteSuccessPartial", { deleted, notFound }),
    };
  }
  return {
    tone: "success",
    message: t("files:bulk.deleteSuccess", { count: deleted }),
  };
}

function formatBulkReprocessFeedback(
  result: BulkReprocessFilesResponse,
  filesById: ReadonlyMap<string, FileListItem>,
  t: TFunction,
): BulkFeedback {
  const queued = result.queued_ids.length;
  const skipped = result.skipped_ids.length;
  const skippedNames = result.skipped_ids
    .map((id) => filesById.get(id)?.filename)
    .filter((name): name is string => Boolean(name))
    .join(", ");

  if (queued === 0 && skipped > 0) {
    const base = t("files:bulk.reprocessAllSkipped", { skipped });
    return {
      tone: "warning",
      message: skippedNames ? `${base} (${skippedNames})` : base,
    };
  }
  if (skipped > 0) {
    const base = t("files:bulk.reprocessSuccessPartial", { queued, skipped });
    return {
      tone: "warning",
      message: skippedNames ? `${base} (${skippedNames})` : base,
    };
  }
  return {
    tone: "success",
    message: t("files:bulk.reprocessSuccess", { count: queued }),
  };
}

function formatUploadedAt(isoDate: string, locale: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  return `${date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })} · ${date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

const StatusBadge: React.FC<{ status: FileListItem["status"] }> = ({ status }) => {
  const { t } = useTranslation("files");

  switch (status) {
    case "SUCCEEDED":
      return (
        <Badge
          tone="success"
          size="md"
          icon={<CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />}
        >
          {t("status.completed")}
        </Badge>
      );
    case "PROCESSING":
    case "QUEUED":
      return (
        <Badge
          tone="warning"
          size="md"
          icon={<Clock className="w-3.5 h-3.5 text-warning animate-pulse shrink-0" />}
        >
          {t("status.processing")}
        </Badge>
      );
    case "FAILED_RETRYABLE":
    case "FAILED_TERMINAL":
      return (
        <Badge
          tone="error"
          size="md"
          icon={<AlertCircle className="w-3.5 h-3.5 text-error shrink-0" />}
        >
          {t("status.failed")}
        </Badge>
      );
    default:
      return (
        <Badge tone="neutral" size="md" icon={<Clock className="w-3.5 h-3.5 shrink-0" />}>
          {t("status.pending")}
        </Badge>
      );
  }
};

interface DeleteFileModalProps {
  file: FileListItem | null;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

const DeleteFileModal: React.FC<DeleteFileModalProps> = ({
  file,
  deleting,
  error,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation(["files", "common"]);

  if (!file) {
    return null;
  }

  return (
    <Modal
      isOpen
      onClose={onCancel}
      titleId="delete-file-title"
      closeLabel={t("common:actions.cancel")}
      size="md"
      closeDisabled={deleting}
      className="p-6 space-y-4"
    >
      <div className="flex items-start gap-3.5">
        <div className="w-10 h-10 rounded-lg bg-error-container border border-error-border text-error flex items-center justify-center shrink-0">
          <Trash2 className="w-5 h-5" />
        </div>
        <div className="space-y-1 min-w-0">
          <h2 id="delete-file-title" className="font-display text-base font-bold text-on-surface">
            {t("files:delete.confirmTitle")}
          </h2>
          <p className="text-sm text-on-surface-variant break-words">
            {t("files:delete.confirmDescription", { filename: file.filename })}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg bg-error-container border border-error-border px-3.5 py-2.5 text-xs font-medium text-on-error-container"
        >
          <AlertCircle className="w-4 h-4 text-error shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <Button
          variant="secondary"
          onClick={onCancel}
          disabled={deleting}
          className="py-2 min-h-11 sm:min-h-0"
        >
          {t("common:actions.cancel")}
        </Button>
        <Button
          variant="danger"
          onClick={onConfirm}
          loading={deleting}
          className="py-2 min-h-11 sm:min-h-0"
        >
          {deleting ? (
            t("files:delete.deleting")
          ) : (
            <>
              <Trash2 className="w-4 h-4" />
              {t("files:delete.confirmAction")}
            </>
          )}
        </Button>
      </div>
    </Modal>
  );
};

interface FilesTableBodyProps {
  loading: boolean;
  hasError: boolean;
  errorMessage?: string;
  refreshing: boolean;
  files: FileListItem[];
  totalFilesCount: number;
  selectedIds: ReadonlySet<string>;
  reprocessingFileId: string | null;
  locale: string;
  onToggleSelect: (fileId: string) => void;
  onRetry: () => void;
  onClearFilters: () => void;
  onOpenUpload: () => void;
  onReprocessFile: (file: FileListItem) => void;
  onRequestDelete: (file: FileListItem) => void;
}

const FilesTableBody: React.FC<FilesTableBodyProps> = ({
  loading,
  hasError,
  errorMessage,
  refreshing,
  files,
  totalFilesCount,
  selectedIds,
  reprocessingFileId,
  locale,
  onToggleSelect,
  onRetry,
  onClearFilters,
  onOpenUpload,
  onReprocessFile,
  onRequestDelete,
}) => {
  const { t } = useTranslation(["files", "common"]);

  if (loading) {
    return (
      <div
        role="status"
        aria-label={t("common:status.loading")}
        className="divide-y divide-outline-variant"
      >
        {SKELETON_ROWS.map((key) => (
          <div
            key={key}
            className={`grid grid-cols-1 ${TABLE_GRID_CLASS} gap-3 sm:gap-4 px-6 py-4 items-center`}
          >
            <div className="hidden sm:block w-4 h-4 rounded skeleton-shimmer" />
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg skeleton-shimmer shrink-0" />
              <div className="h-4 w-52 max-w-full rounded-md skeleton-shimmer" />
            </div>
            <div className="h-3.5 w-32 rounded-md skeleton-shimmer" />
            <div className="sm:flex sm:justify-end">
              <div className="h-6 w-24 rounded-full skeleton-shimmer" />
            </div>
            <div className="hidden sm:flex sm:justify-end">
              <div className="h-8 w-8 rounded-lg skeleton-shimmer" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="p-12 text-center flex flex-col items-center space-y-3">
        <div className="w-12 h-12 rounded-lg bg-error-container border border-error-border text-error flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-on-surface">
            {t("files:error.title")}
          </h2>
          <p className="text-sm text-on-surface-variant">
            {errorMessage ?? t("files:error.message")}
          </p>
        </div>
        <Button onClick={onRetry} disabled={refreshing} className="py-2 min-h-11 sm:min-h-0">
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? t("common:status.loading") : t("files:error.retryCta")}
        </Button>
      </div>
    );
  }

  if (files.length === 0) {
    if (totalFilesCount > 0) {
      return (
        <div className="p-10 text-center flex flex-col items-center space-y-3">
          <div className="w-11 h-11 rounded-lg bg-surface-variant border border-outline-variant text-on-surface-variant flex items-center justify-center">
            <Search className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-on-surface">
              {t("files:filteredEmpty.title")}
            </h2>
            <p className="text-sm text-on-surface-variant max-w-sm">
              {t("files:filteredEmpty.subtitle")}
            </p>
          </div>
          <Button variant="secondary" onClick={onClearFilters} className="min-h-11 sm:min-h-0">
            {t("files:filteredEmpty.clearCta")}
          </Button>
        </div>
      );
    }

    return (
      <div className="p-12 text-center flex flex-col items-center space-y-4">
        <div className="w-12 h-12 rounded-lg bg-primary-soft border border-primary-container text-primary flex items-center justify-center">
          <FileText className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-on-surface">
            {t("files:empty.title")}
          </h2>
          <p className="text-sm text-on-surface-variant max-w-sm">{t("files:empty.subtitle")}</p>
        </div>
        <Button onClick={onOpenUpload} className="min-h-11 sm:min-h-0">
          <Upload className="w-4 h-4" />
          {t("files:empty.uploadCta")}
        </Button>
      </div>
    );
  }

  return (
    <div
      className={`divide-y divide-outline-variant transition-opacity duration-200 ${
        refreshing ? "opacity-55 pointer-events-none" : "opacity-100"
      }`}
    >
      {files.map((file) => {
        const isSelected = selectedIds.has(file.id);
        const isFailed = file.status === "FAILED_TERMINAL" || file.status === "FAILED_RETRYABLE";
        const isReprocessing = reprocessingFileId === file.id;
        return (
          <div
            key={file.id}
            className={`flex flex-col sm:grid ${TABLE_GRID_CLASS} gap-2.5 sm:gap-4 px-5 sm:px-6 py-3.5 sm:items-center transition-colors ${
              isSelected
                ? "bg-primary-soft/75 hover:bg-primary-soft"
                : "even:bg-surface/40 hover:bg-primary-soft/45"
            }`}
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0 sm:contents">
              <div className="flex items-center shrink-0">
                <label className="inline-flex items-center justify-center min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 -ml-3 sm:ml-0 -my-1.5 sm:my-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    aria-label={t("files:bulk.selectFile", { filename: file.filename })}
                    onChange={() => onToggleSelect(file.id)}
                    className="w-4 h-4 rounded border-outline text-primary accent-primary focus:ring-2 focus:ring-primary/30 cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-primary-soft border border-primary-container text-primary flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span
                    className="block text-sm font-medium text-on-surface truncate"
                    title={file.filename}
                  >
                    {file.filename}
                  </span>
                  {isFailed && (
                    <p className="text-caption text-on-error-container line-clamp-2">
                      {t("files:status.failedHint")}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 sm:contents pl-7 sm:pl-0">
              <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                {formatUploadedAt(file.created_at, locale)}
              </span>
              <div className="flex items-center gap-2 sm:contents">
                <div className="sm:flex sm:justify-end">
                  <StatusBadge status={file.status} />
                </div>
                <div className="flex items-center justify-end gap-1">
                  {isFailed && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onReprocessFile(file)}
                      disabled={isReprocessing}
                      aria-label={`${t("files:actions.reprocess")}: ${file.filename}`}
                      title={t("files:actions.reprocess")}
                      className="min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 text-primary hover:bg-primary-soft"
                    >
                      <RefreshCw className={cn("w-4 h-4", isReprocessing && "animate-spin")} />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onRequestDelete(file)}
                    aria-label={`${t("files:delete.button")}: ${file.filename}`}
                    title={t("files:delete.button")}
                    className="min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 hover:text-error hover:bg-error-container/70"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const MOBILE_SELECT_ALL_ID = "files-mobile-select-all";

const LoadMoreFilesFooter: React.FC<{
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
}> = ({ hasNextPage, isFetchingNextPage, onLoadMore }) => {
  const { t } = useTranslation("files");
  if (!hasNextPage) {
    return null;
  }
  return (
    <div className="px-5 sm:px-6 py-3 border-t border-outline-variant bg-surface flex justify-center">
      <Button
        variant="secondary"
        size="sm"
        loading={isFetchingNextPage}
        onClick={onLoadMore}
        className="min-h-11 sm:min-h-0"
      >
        {isFetchingNextPage ? t("loadingMore") : t("loadMore")}
      </Button>
    </div>
  );
};

const FilesFilterToolbar: React.FC<{
  searchQuery: string;
  statusFilter: FileStatusFilter;
  onSearchChange: (query: string) => void;
  onStatusFilterChange: (filter: FileStatusFilter) => void;
}> = ({ searchQuery, statusFilter, onSearchChange, onStatusFilterChange }) => {
  const { t } = useTranslation("files");
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="relative w-full sm:w-72">
        <Search
          aria-hidden="true"
          className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          className={cn(
            "w-full pl-8 py-1.5 min-h-11 sm:min-h-0 text-xs rounded-md border border-outline-variant bg-surface-elevated text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
            searchQuery.length > 0 ? "pr-9 sm:pr-7" : "pr-2.5",
          )}
        />
        {searchQuery.length > 0 && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label={t("clearSearch")}
            className="absolute right-0 sm:right-1 top-1/2 -translate-y-1/2 min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 flex items-center justify-center sm:p-0.5 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 p-0.5 bg-surface-elevated border border-outline-variant rounded-md self-start sm:self-auto">
        {STATUS_FILTERS.map((filterId) => {
          const isActive = statusFilter === filterId;
          return (
            <button
              key={filterId}
              type="button"
              aria-pressed={isActive}
              onClick={() => onStatusFilterChange(filterId)}
              className={cn(
                "px-2.5 py-1 min-h-11 sm:min-h-0 rounded-sm text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                isActive
                  ? "bg-primary-soft text-on-primary-container"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-variant",
              )}
            >
              {t(`filters.${filterId}`)}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const FilesHeader: React.FC<{
  loading: boolean;
  manualRefreshing: boolean;
  isFetching: boolean;
  onRefresh: () => void;
  onOpenUpload: () => void;
}> = ({ loading, manualRefreshing, isFetching, onRefresh, onOpenUpload }) => {
  const { t } = useTranslation("files");
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
      <div className="space-y-0.5">
        <h1 className="font-display text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
          {t("title")}
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant text-pretty">{t("subtitle")}</p>
      </div>

      <div className="flex items-center gap-2 self-start sm:self-auto">
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          disabled={loading || manualRefreshing}
          className="min-h-11 sm:min-h-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${manualRefreshing || (isFetching && !loading) ? "animate-spin text-primary" : ""}`}
          />
          {t("refreshButton")}
        </Button>

        <Button size="sm" onClick={onOpenUpload} className="min-h-11 sm:min-h-0">
          <Upload className="w-3.5 h-3.5" />
          {t("uploadButton")}
        </Button>
      </div>
    </div>
  );
};

export const FilesPage: React.FC = () => {
  const { t, i18n } = useTranslation(["files", "common"]);
  const queryClient = useQueryClient();
  const filesQuery = useFilesInfiniteQuery();
  const deleteFileMutation = useDeleteFileMutation();
  const bulkDeleteMutation = useBulkDeleteFilesMutation();
  const bulkReprocessMutation = useBulkReprocessFilesMutation();
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isDropActive, setIsDropActive] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[] | null>(null);
  const [reprocessingFileId, setReprocessingFileId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FileStatusFilter>("all");
  const [sortField, setSortField] = useState<FileSortField>("created_at");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [fileToDelete, setFileToDelete] = useState<FileListItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [isBulkReprocessOpen, setIsBulkReprocessOpen] = useState(false);
  const [bulkReprocessError, setBulkReprocessError] = useState<string | null>(null);
  const [bulkFeedback, setBulkFeedback] = useState<BulkFeedback | null>(null);

  const locale = i18n.language || "pt-BR";
  const files = useMemo(
    () => filesQuery.data?.pages.flatMap((page) => page.files) ?? [],
    [filesQuery.data],
  );
  const filesById = useMemo(() => new Map(files.map((file) => [file.id, file])), [files]);
  const loading = filesQuery.isPending;
  const hasError = filesQuery.isError;
  const deleting = deleteFileMutation.isPending;
  const bulkDeleting = bulkDeleteMutation.isPending;
  const bulkReprocessing = bulkReprocessMutation.isPending;
  const bulkBusy = bulkDeleting || bulkReprocessing;
  const isFetching = filesQuery.isFetching;

  useEffect(() => {
    setSelectedIds((prev) => {
      const pruned = pruneSelection(prev, files);
      return pruned.size === prev.size ? prev : pruned;
    });
  }, [files]);

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await filesQuery.refetch();
    } finally {
      setManualRefreshing(false);
    }
  }, [filesQuery]);

  const handleSort = (field: FileSortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "filename" ? "asc" : "desc");
    }
  };

  const filteredFiles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return files.filter((file) => {
      if (!matchesStatusFilter(file.status, statusFilter)) {
        return false;
      }
      if (query && !file.filename.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [files, searchQuery, statusFilter]);

  const sortedFiles = useMemo(
    () => sortFiles(filteredFiles, sortField, sortDirection, locale),
    [filteredFiles, sortField, sortDirection, locale],
  );

  const selectionState = useMemo(
    () => getSelectionState(selectedIds, sortedFiles),
    [selectedIds, sortedFiles],
  );

  const selectedVisibleIds = useMemo(
    () => getSelectedVisibleIds(selectedIds, sortedFiles),
    [selectedIds, sortedFiles],
  );

  const selectedVisibleFiles = useMemo(
    () =>
      selectedVisibleIds
        .map((id) => filesById.get(id))
        .filter((file): file is FileListItem => Boolean(file)),
    [selectedVisibleIds, filesById],
  );

  const reprocessPartition = useMemo(
    () => partitionFilesForReprocess(selectedVisibleFiles),
    [selectedVisibleFiles],
  );

  const handleToggleSelect = useCallback((fileId: string) => {
    setSelectedIds((prev) => toggleFileSelection(prev, fileId));
  }, []);

  const handleToggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => toggleSelectAll(prev, sortedFiles));
  }, [sortedFiles]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const handleClearFilters = useCallback(() => {
    setSearchQuery("");
    setStatusFilter("all");
  }, []);

  const handleConfirmDelete = async () => {
    if (!fileToDelete) {
      return;
    }
    setDeleteError(null);
    try {
      await deleteFileMutation.mutateAsync(fileToDelete.id);
      setSelectedIds((prev) => {
        if (!prev.has(fileToDelete.id)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(fileToDelete.id);
        return next;
      });
      setFileToDelete(null);
    } catch (err: unknown) {
      setDeleteError(getLocalizedApiError(err, t, "files:delete.error"));
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedVisibleIds.length === 0) {
      return;
    }
    setBulkDeleteError(null);
    try {
      const result = await bulkDeleteMutation.mutateAsync(selectedVisibleIds);
      setIsBulkDeleteOpen(false);
      setSelectedIds(new Set());
      setBulkFeedback(formatBulkDeleteFeedback(result, t));
    } catch (err: unknown) {
      setBulkDeleteError(getLocalizedApiError(err, t, "files:bulk.deleteError"));
    }
  };

  const handleConfirmBulkReprocess = async () => {
    if (selectedVisibleIds.length === 0 || reprocessPartition.eligible.length === 0) {
      return;
    }
    setBulkReprocessError(null);
    try {
      const result = await bulkReprocessMutation.mutateAsync(selectedVisibleIds);
      setIsBulkReprocessOpen(false);
      setSelectedIds(new Set());
      setBulkFeedback(formatBulkReprocessFeedback(result, filesById, t));
    } catch (err: unknown) {
      setBulkReprocessError(getLocalizedApiError(err, t, "files:bulk.reprocessError"));
    }
  };

  const handleCloseDeleteModal = useCallback(() => {
    setFileToDelete(null);
    setDeleteError(null);
  }, []);

  const handleRequestDelete = useCallback((file: FileListItem) => {
    setDeleteError(null);
    setFileToDelete(file);
  }, []);

  const handleReprocessSingleFile = useCallback(
    async (file: FileListItem) => {
      setReprocessingFileId(file.id);
      try {
        const result = await bulkReprocessMutation.mutateAsync([file.id]);
        setBulkFeedback(formatBulkReprocessFeedback(result, filesById, t));
      } catch (err: unknown) {
        setBulkFeedback({
          tone: "warning",
          message: getLocalizedApiError(err, t, "files:bulk.reprocessError"),
        });
      } finally {
        setReprocessingFileId(null);
      }
    },
    [bulkReprocessMutation, filesById, t],
  );

  const handleDropzoneDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDropActive(true);
  }, []);

  const handleDropzoneDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDropActive(false);
  }, []);

  const handleDropzoneDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDropActive(false);
    const nextFiles = Array.from(event.dataTransfer.files);
    if (nextFiles.length === 0) {
      return;
    }
    setDroppedFiles(nextFiles);
    setIsUploadModalOpen(true);
  }, []);

  const showSelectionControls = !loading && !hasError && sortedFiles.length > 0;
  const showToolbar = !loading && !hasError && files.length > 0;
  const showMobileSort = !loading && !hasError && sortedFiles.length > 1;

  return (
    <div className="max-w-[1120px] mx-auto flex flex-col space-y-4 pb-6">
      {/* Header */}
      <FilesHeader
        loading={loading}
        manualRefreshing={manualRefreshing}
        isFetching={isFetching}
        onRefresh={() => void handleRefresh()}
        onOpenUpload={() => setIsUploadModalOpen(true)}
      />

      {/* Search & Status Filter Toolbar */}
      {showToolbar && (
        <FilesFilterToolbar
          searchQuery={searchQuery}
          statusFilter={statusFilter}
          onSearchChange={setSearchQuery}
          onStatusFilterChange={setStatusFilter}
        />
      )}

      {/* Feedback Banner */}
      <BulkFeedbackBanner feedback={bulkFeedback} onDismiss={() => setBulkFeedback(null)} />

      {/* Contextual Bulk Action Bar */}
      {showSelectionControls && (
        <BulkActionsBar
          selectedCount={selectionState.selectedCount}
          eligibleReprocessCount={reprocessPartition.eligible.length}
          busy={bulkBusy}
          onReprocess={() => {
            setBulkReprocessError(null);
            setIsBulkReprocessOpen(true);
          }}
          onDelete={() => {
            setBulkDeleteError(null);
            setIsBulkDeleteOpen(true);
          }}
          onClear={handleClearSelection}
        />
      )}

      {/* Mobile Sort Controls */}
      {showMobileSort && (
        <div className="flex sm:hidden items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-surface-elevated border border-outline-variant rounded-lg">
            <SortButton
              label={t("files:table.filename")}
              active={sortField === "filename"}
              direction={sortDirection}
              onClick={() => handleSort("filename")}
              className="px-2.5 py-1.5 min-h-11 rounded-md"
            />
            <SortButton
              label={t("files:table.uploadedAt")}
              active={sortField === "created_at"}
              direction={sortDirection}
              onClick={() => handleSort("created_at")}
              className="px-2.5 py-1.5 min-h-11 rounded-md"
            />
          </div>
        </div>
      )}

      {/* Files Table Card (also accepts drag-and-drop PDFs) */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Drag-and-drop target supplements the accessible Upload Files button */}
      <div
        onDragOver={handleDropzoneDragOver}
        onDragLeave={handleDropzoneDragLeave}
        onDrop={handleDropzoneDrop}
        className={cn(
          "bg-surface-elevated rounded-lg border shadow-card overflow-hidden transition-colors",
          isDropActive ? "border-primary ring-2 ring-primary/20" : "border-outline-variant",
        )}
      >
        {/* Column Headers */}
        <div
          className={`${showSelectionControls ? "flex" : "hidden"} sm:grid ${TABLE_GRID_CLASS} gap-3 sm:gap-4 px-5 sm:px-6 py-1 sm:py-2.5 border-b border-outline-variant bg-surface-variant text-caption font-semibold text-on-surface-variant uppercase tracking-wider items-center`}
        >
          <div className="flex items-center gap-3">
            {showSelectionControls && (
              <label
                htmlFor={MOBILE_SELECT_ALL_ID}
                className="flex items-center gap-3 min-h-11 sm:min-h-0 -ml-3 sm:ml-0 pl-3.5 sm:pl-0 pr-2 sm:pr-0 cursor-pointer"
              >
                <SelectAllCheckbox
                  id={MOBILE_SELECT_ALL_ID}
                  allSelected={selectionState.allSelected}
                  isIndeterminate={selectionState.isIndeterminate}
                  onChange={handleToggleSelectAll}
                />
                <span className="sm:hidden normal-case tracking-normal text-xs font-medium">
                  {t("files:bulk.selectAll")}
                </span>
              </label>
            )}
          </div>
          <div className="hidden sm:block">
            <SortButton
              label={t("files:table.filename")}
              active={sortField === "filename"}
              direction={sortDirection}
              onClick={() => handleSort("filename")}
            />
          </div>
          <div className="hidden sm:block">
            <SortButton
              label={t("files:table.uploadedAt")}
              active={sortField === "created_at"}
              direction={sortDirection}
              onClick={() => handleSort("created_at")}
            />
          </div>
          <div className="hidden sm:block text-right">{t("files:table.status")}</div>
          <div className="hidden sm:block text-right">{t("files:table.actions")}</div>
        </div>

        {/* Body */}
        <FilesTableBody
          loading={loading}
          hasError={hasError}
          errorMessage={
            hasError ? getLocalizedApiError(filesQuery.error, t, "files:error.message") : undefined
          }
          refreshing={manualRefreshing}
          files={sortedFiles}
          totalFilesCount={files.length}
          selectedIds={selectedIds}
          reprocessingFileId={reprocessingFileId}
          locale={locale}
          onToggleSelect={handleToggleSelect}
          onRetry={() => void handleRefresh()}
          onClearFilters={handleClearFilters}
          onOpenUpload={() => setIsUploadModalOpen(true)}
          onReprocessFile={(file) => void handleReprocessSingleFile(file)}
          onRequestDelete={handleRequestDelete}
        />

        {!loading && !hasError && (
          <LoadMoreFilesFooter
            hasNextPage={filesQuery.hasNextPage}
            isFetchingNextPage={filesQuery.isFetchingNextPage}
            onLoadMore={() => void filesQuery.fetchNextPage()}
          />
        )}
      </div>

      <UploadModal
        isOpen={isUploadModalOpen}
        initialFiles={droppedFiles}
        onConsumeInitialFiles={() => setDroppedFiles(null)}
        onClose={() => setIsUploadModalOpen(false)}
        onUploadComplete={() => {
          void invalidateFileDependentQueries(queryClient);
        }}
      />

      <DeleteFileModal
        file={fileToDelete}
        deleting={deleting}
        error={deleteError}
        onCancel={handleCloseDeleteModal}
        onConfirm={handleConfirmDelete}
      />

      <BulkDeleteModal
        isOpen={isBulkDeleteOpen}
        count={selectionState.selectedCount}
        deleting={bulkDeleting}
        error={bulkDeleteError}
        onCancel={() => {
          setIsBulkDeleteOpen(false);
          setBulkDeleteError(null);
        }}
        onConfirm={() => void handleConfirmBulkDelete()}
      />

      <BulkReprocessModal
        isOpen={isBulkReprocessOpen}
        partition={reprocessPartition}
        reprocessing={bulkReprocessing}
        error={bulkReprocessError}
        onCancel={() => {
          setIsBulkReprocessOpen(false);
          setBulkReprocessError(null);
        }}
        onConfirm={() => void handleConfirmBulkReprocess()}
      />
    </div>
  );
};
