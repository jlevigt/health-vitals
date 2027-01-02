import type { FileListItem } from "@health-vitals/contracts";
import { AlertCircle, AlertTriangle, CheckCircle2, RefreshCw, Trash2, X } from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button, Modal } from "@/components/ui";

export type BulkFeedbackTone = "success" | "warning";

export interface BulkFeedback {
  tone: BulkFeedbackTone;
  message: string;
}

export interface ReprocessPartition {
  eligible: FileListItem[];
  succeeded: FileListItem[];
  skippedActive: FileListItem[];
}

export function partitionFilesForReprocess(files: readonly FileListItem[]): ReprocessPartition {
  const eligible: FileListItem[] = [];
  const succeeded: FileListItem[] = [];
  const skippedActive: FileListItem[] = [];

  for (const file of files) {
    if (file.status === "SUCCEEDED") {
      eligible.push(file);
      succeeded.push(file);
    } else if (file.status === "FAILED_TERMINAL" || file.status === "FAILED_RETRYABLE") {
      eligible.push(file);
    } else {
      skippedActive.push(file);
    }
  }

  return { eligible, succeeded, skippedActive };
}

interface SelectAllCheckboxProps {
  id?: string;
  allSelected: boolean;
  isIndeterminate: boolean;
  disabled?: boolean;
  onChange: () => void;
}

export const SelectAllCheckbox: React.FC<SelectAllCheckboxProps> = ({
  id,
  allSelected,
  isIndeterminate,
  disabled = false,
  onChange,
}) => {
  const { t } = useTranslation("files");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = isIndeterminate;
    }
  }, [isIndeterminate]);

  return (
    <input
      ref={inputRef}
      id={id}
      type="checkbox"
      checked={allSelected}
      aria-checked={isIndeterminate ? "mixed" : allSelected}
      aria-label={t("bulk.selectAll")}
      disabled={disabled}
      onChange={onChange}
      className="w-4 h-4 rounded border-outline text-primary accent-primary focus:ring-2 focus:ring-primary/30 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
    />
  );
};

interface BulkActionsBarProps {
  selectedCount: number;
  eligibleReprocessCount: number;
  busy: boolean;
  onReprocess: () => void;
  onDelete: () => void;
  onClear: () => void;
}

export const BulkActionsBar: React.FC<BulkActionsBarProps> = ({
  selectedCount,
  eligibleReprocessCount,
  busy,
  onReprocess,
  onDelete,
  onClear,
}) => {
  const { t } = useTranslation("files");
  const reprocessHintId = useId();

  if (selectedCount === 0) {
    return null;
  }

  const reprocessDisabled = busy || eligibleReprocessCount === 0;
  const showNoEligibleHint = eligibleReprocessCount === 0;

  return (
    <div
      role="toolbar"
      aria-label={t("bulk.toolbarLabel")}
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-primary-soft border border-primary-container"
    >
      <div className="space-y-0.5 min-w-0">
        <span className="block text-sm font-semibold text-on-primary-container tabular-nums">
          {t("bulk.selectedCount", { count: selectedCount })}
        </span>
        {showNoEligibleHint && (
          <p id={reprocessHintId} className="text-caption text-on-primary-container/90">
            {t("bulk.noEligibleTooltip")}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          onClick={onReprocess}
          disabled={reprocessDisabled}
          aria-describedby={showNoEligibleHint ? reprocessHintId : undefined}
          title={showNoEligibleHint ? t("bulk.noEligibleTooltip") : undefined}
          className="py-1.5 px-3 min-h-11 sm:min-h-0 text-xs"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {t("bulk.reprocessButton")}
        </Button>

        <Button
          variant="danger"
          onClick={onDelete}
          disabled={busy}
          className="py-1.5 px-3 min-h-11 sm:min-h-0 text-xs"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {t("bulk.deleteButton")}
        </Button>

        <Button
          variant="ghost"
          onClick={onClear}
          disabled={busy}
          className="py-1.5 px-2.5 min-h-11 sm:min-h-0 text-xs"
        >
          <X className="w-3.5 h-3.5" />
          {t("bulk.clearButton")}
        </Button>
      </div>
    </div>
  );
};

interface BulkFeedbackBannerProps {
  feedback: BulkFeedback | null;
  onDismiss: () => void;
}

export const BulkFeedbackBanner: React.FC<BulkFeedbackBannerProps> = ({ feedback, onDismiss }) => {
  const { t } = useTranslation("files");

  if (!feedback) {
    return null;
  }

  const isSuccess = feedback.tone === "success";
  const containerClass = isSuccess
    ? "bg-success-container border-success-border text-on-success-container"
    : "bg-warning-container border-warning-border text-on-warning-container";
  const Icon = isSuccess ? CheckCircle2 : AlertCircle;
  const iconClass = isSuccess ? "text-success" : "text-warning";

  return (
    <output
      aria-live="polite"
      className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm font-medium ${containerClass}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon className={`w-4 h-4 shrink-0 ${iconClass}`} />
        <span className="break-words">{feedback.message}</span>
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={onDismiss}
        aria-label={t("bulk.dismissFeedback")}
        className="min-w-11 min-h-11 sm:w-7 sm:h-7 sm:min-w-0 sm:min-h-0 shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </Button>
    </output>
  );
};

interface BulkDeleteModalProps {
  isOpen: boolean;
  count: number;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export const BulkDeleteModal: React.FC<BulkDeleteModalProps> = ({
  isOpen,
  count,
  deleting,
  error,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation(["files", "common"]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      titleId="bulk-delete-files-title"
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
          <h2
            id="bulk-delete-files-title"
            className="font-display text-base font-bold text-on-surface"
          >
            {t("files:bulk.deleteConfirmTitle")}
          </h2>
          <p className="text-sm text-on-surface-variant break-words">
            {t("files:bulk.deleteConfirmDescription", { count })}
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
            t("files:bulk.deleting")
          ) : (
            <>
              <Trash2 className="w-4 h-4" />
              {t("files:bulk.deleteConfirmAction")}
            </>
          )}
        </Button>
      </div>
    </Modal>
  );
};

interface BulkReprocessModalProps {
  isOpen: boolean;
  partition: ReprocessPartition;
  reprocessing: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export const BulkReprocessModal: React.FC<BulkReprocessModalProps> = ({
  isOpen,
  partition,
  reprocessing,
  error,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation(["files", "common"]);
  const { eligible, succeeded, skippedActive } = partition;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      titleId="bulk-reprocess-files-title"
      closeLabel={t("common:actions.cancel")}
      size="md"
      closeDisabled={reprocessing}
      className="p-6 space-y-4"
    >
      <div className="flex items-start gap-3.5">
        <div className="w-10 h-10 rounded-lg bg-primary-soft border border-primary-container text-primary flex items-center justify-center shrink-0">
          <RefreshCw className="w-5 h-5" />
        </div>
        <div className="space-y-1 min-w-0">
          <h2
            id="bulk-reprocess-files-title"
            className="font-display text-base font-bold text-on-surface"
          >
            {t("files:bulk.reprocessConfirmTitle")}
          </h2>
          <p className="text-sm text-on-surface-variant break-words">
            {t("files:bulk.reprocessConfirmDescription", { count: eligible.length })}
          </p>
        </div>
      </div>

      {succeeded.length > 0 && (
        <div className="rounded-lg bg-warning-container border border-warning-border px-3.5 py-2.5 text-xs text-on-warning-container flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <p className="font-semibold">
              {t("files:bulk.overwriteWarning", { count: succeeded.length })}
            </p>
            <ul className="font-mono space-y-0.5 break-all">
              {succeeded.map((file) => (
                <li key={file.id}>{file.filename}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {skippedActive.length > 0 && (
        <div className="rounded-lg bg-surface-variant border border-outline-variant px-3.5 py-2.5 text-xs text-on-surface-variant space-y-1">
          <p className="font-semibold text-on-surface">
            {t("files:bulk.skippedListLabel", { count: skippedActive.length })}
          </p>
          <ul className="font-mono space-y-0.5 break-all">
            {skippedActive.map((file) => (
              <li key={file.id}>{file.filename}</li>
            ))}
          </ul>
        </div>
      )}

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
          disabled={reprocessing}
          className="py-2 min-h-11 sm:min-h-0"
        >
          {t("common:actions.cancel")}
        </Button>
        <Button
          onClick={onConfirm}
          disabled={eligible.length === 0}
          loading={reprocessing}
          className="py-2 min-h-11 sm:min-h-0"
        >
          {reprocessing ? (
            t("files:bulk.reprocessing")
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              {t("files:bulk.reprocessConfirmAction")}
            </>
          )}
        </Button>
      </div>
    </Modal>
  );
};
