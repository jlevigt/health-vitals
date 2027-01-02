import { AlertCircle, CheckCircle2, FileText, Loader2, Upload, X } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { filesApi } from "@/api/files";
import { Button, buttonVariants, Modal } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getLocalizedApiError } from "@/utils/errors";
import { formatNumericValue } from "@/utils/formatters";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

type QueuedFileStatus = "pending" | "uploading" | "uploaded" | "failed";

interface QueuedFile {
  id: string;
  file: File;
  status: QueuedFileStatus;
  errorReason?: string;
}

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadComplete: () => void;
  initialFiles?: File[] | null;
  onConsumeInitialFiles?: () => void;
}

function formatFileSize(bytes: number, locale: string): string {
  if (bytes < 1024) {
    return `${formatNumericValue(bytes, locale)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${formatNumericValue(Number(kb.toFixed(1)), locale)} KB`;
  }
  return `${formatNumericValue(Number((kb / 1024).toFixed(2)), locale)} MB`;
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function partitionSelectedFiles(files: readonly File[]): {
  valid: QueuedFile[];
  invalidTypeCount: number;
  oversizedCount: number;
} {
  const valid: QueuedFile[] = [];
  let invalidTypeCount = 0;
  let oversizedCount = 0;

  for (const file of files) {
    if (!isPdfFile(file)) {
      invalidTypeCount += 1;
      continue;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      oversizedCount += 1;
      continue;
    }
    valid.push({
      id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
      file,
      status: "pending",
    });
  }

  return { valid, invalidTypeCount, oversizedCount };
}

interface QueuedFileListProps {
  files: QueuedFile[];
  uploading: boolean;
  locale: string;
  removeLabel: string;
  onRemove: (id: string) => void;
}

const QueuedFileList: React.FC<QueuedFileListProps> = ({
  files,
  uploading,
  locale,
  removeLabel,
  onRemove,
}) => {
  if (files.length === 0) {
    return null;
  }

  return (
    <div className="mt-4 space-y-2">
      {files.map((entry) => {
        const isCompleted = entry.status === "uploaded";
        const isCurrent = entry.status === "uploading";
        const isFailed = entry.status === "failed";

        return (
          <div
            key={entry.id}
            className="flex flex-col gap-1 px-3 py-2.5 bg-surface rounded-lg border border-outline-variant text-sm"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-container text-primary flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-on-surface truncate">{entry.file.name}</p>
                  <p className="text-caption font-mono text-on-surface-variant tabular-nums">
                    {formatFileSize(entry.file.size, locale)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {isCompleted && <CheckCircle2 className="w-4 h-4 text-success" />}
                {isCurrent && <Loader2 className="w-4 h-4 text-primary animate-spin" />}
                {isFailed && !uploading && <AlertCircle className="w-4 h-4 text-error" />}
                {uploading && entry.status === "pending" && (
                  <span className="block w-2 h-2 rounded-full bg-outline mx-1" />
                )}
                {!uploading && !isCompleted && (
                  <button
                    type="button"
                    onClick={() => onRemove(entry.id)}
                    aria-label={`${removeLabel}: ${entry.file.name}`}
                    className="p-1.5 min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-md text-on-surface-variant hover:text-error hover:bg-error-container transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {isFailed && entry.errorReason && (
              <p className="pl-10 text-caption text-on-error-container break-words">
                {entry.errorReason}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen,
  onClose,
  onUploadComplete,
  initialFiles,
  onConsumeInitialFiles,
}) => {
  const { t, i18n } = useTranslation(["files", "common"]);
  const locale = i18n.language || "pt-BR";
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const notifiedCompleteRef = useRef(false);

  const resetState = useCallback(() => {
    setQueuedFiles([]);
    setError(null);
    setSuccess(false);
    setUploading(false);
    setIsDragOver(false);
    notifiedCompleteRef.current = false;
  }, []);

  const handleClose = () => {
    if (uploading) {
      return;
    }
    const hadUploadedFiles = queuedFiles.some((entry) => entry.status === "uploaded");
    if (hadUploadedFiles && !notifiedCompleteRef.current) {
      notifiedCompleteRef.current = true;
      onUploadComplete();
    }
    resetState();
    onClose();
  };

  const appendFiles = useCallback(
    (incoming: readonly File[]) => {
      if (incoming.length === 0) {
        return;
      }
      const { valid, invalidTypeCount, oversizedCount } = partitionSelectedFiles(incoming);
      if (valid.length > 0) {
        setQueuedFiles((prev) => [...prev, ...valid]);
      }

      const skippedCount = invalidTypeCount + oversizedCount;
      if (skippedCount > 0) {
        if (valid.length > 0) {
          setError(t("files:uploadModal.skippedFilesWarning", { count: skippedCount }));
        } else if (oversizedCount > 0 && invalidTypeCount === 0) {
          setError(t("files:uploadModal.maxSizeError"));
        } else {
          setError(t("files:uploadModal.onlyPdfError"));
        }
      } else {
        setError(null);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!isOpen || !initialFiles || initialFiles.length === 0) {
      return;
    }
    appendFiles(initialFiles);
    onConsumeInitialFiles?.();
  }, [isOpen, initialFiles, appendFiles, onConsumeInitialFiles]);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      appendFiles(Array.from(e.dataTransfer.files));
    },
    [appendFiles],
  );

  const onFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      appendFiles(Array.from(e.target.files));
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const removeFile = (id: string) => {
    setQueuedFiles((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUpload = async () => {
    const pendingEntries = queuedFiles.filter((entry) => entry.status !== "uploaded");
    if (pendingEntries.length === 0) {
      return;
    }

    setUploading(true);
    setError(null);
    let currentFileId: string | null = null;
    let currentFileName: string | null = null;

    try {
      const { files: uploadConfigs } = await filesApi.getUploadUrls(
        pendingEntries.map(({ file }) => ({
          original_filename: file.name,
          size_bytes: file.size,
          content_type: file.type || "application/pdf",
        })),
      );

      for (let i = 0; i < pendingEntries.length; i++) {
        const entry = pendingEntries[i];
        const config = uploadConfigs[i];
        currentFileId = entry.id;
        currentFileName = entry.file.name;

        setQueuedFiles((prev) =>
          prev.map((item) =>
            item.id === entry.id ? { ...item, status: "uploading", errorReason: undefined } : item,
          ),
        );

        await filesApi.uploadFileToUrl(config.upload_url, entry.file);
        await filesApi.completeUpload(config.file_id);

        setQueuedFiles((prev) =>
          prev.map((item) =>
            item.id === entry.id ? { ...item, status: "uploaded", errorReason: undefined } : item,
          ),
        );
      }

      setSuccess(true);
      setUploading(false);
      if (!notifiedCompleteRef.current) {
        notifiedCompleteRef.current = true;
        onUploadComplete();
      }
    } catch (err: unknown) {
      const reason = getLocalizedApiError(err, t, "files:uploadModal.uploadFailed");
      if (currentFileId) {
        setQueuedFiles((prev) =>
          prev.map((item) =>
            item.id === currentFileId ? { ...item, status: "failed", errorReason: reason } : item,
          ),
        );
      }
      setError(
        currentFileName
          ? t("files:uploadModal.fileUploadFailed", { filename: currentFileName, reason })
          : reason,
      );
      setUploading(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  const completedCount = queuedFiles.filter((entry) => entry.status === "uploaded").length;
  const remainingCount = queuedFiles.length - completedCount;
  const progressPercent =
    queuedFiles.length > 0 ? Math.round((completedCount / queuedFiles.length) * 100) : 0;

  const uploadActionLabel =
    remainingCount === 0
      ? t("files:uploadModal.uploadAction")
      : t("files:uploadModal.uploadAction", { count: remainingCount });

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      titleId="upload-modal-title"
      closeLabel={t("common:actions.close")}
      size="lg"
      closeDisabled={uploading}
      className="overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant">
        <div>
          <h2 id="upload-modal-title" className="font-display text-lg font-bold text-on-surface">
            {t("files:uploadModal.title")}
          </h2>
          <p className="text-xs text-on-surface-variant mt-0.5">
            {t("files:uploadModal.subtitle")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleClose}
          disabled={uploading}
          aria-label={t("common:actions.close")}
          className="p-1.5 min-w-11 min-h-11 sm:min-w-0 sm:min-h-0"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      {/* Body */}
      <div className="p-6">
        {success ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center py-6 text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-lg bg-success-container border border-success-border text-success flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-on-surface">
                {t("files:uploadModal.successTitle")}
              </h3>
              <p className="text-sm text-on-surface-variant">
                {t("files:uploadModal.successSubtitle")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Link
                to="/files"
                onClick={handleClose}
                className={buttonVariants({
                  variant: "secondary",
                  className: "min-h-11 sm:min-h-0",
                })}
              >
                {t("files:uploadModal.viewFilesCta")}
              </Link>
              <Button onClick={handleClose} className="min-h-11 sm:min-h-0">
                {t("files:uploadModal.doneCta")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept="application/pdf"
              onChange={onFileSelect}
              multiple
            />

            <button
              type="button"
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
              onClick={() => !uploading && fileInputRef.current?.click()}
              disabled={uploading}
              className={cn(
                "w-full border-2 border-dashed rounded-lg p-7 flex flex-col items-center justify-center text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                isDragOver
                  ? "border-primary bg-primary-soft"
                  : "border-outline bg-surface hover:border-primary hover:bg-primary-soft/50",
                uploading && "opacity-60 pointer-events-none",
              )}
            >
              <div
                className={cn(
                  "w-11 h-11 rounded-lg flex items-center justify-center mb-3 transition-colors",
                  isDragOver
                    ? "bg-primary text-on-primary"
                    : "bg-primary-soft border border-primary-container text-primary",
                )}
              >
                <Upload className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-on-surface">
                {t("files:uploadModal.dropzoneTitle")}
              </p>
              <p className="text-xs text-on-surface-variant mt-1">
                {t("files:uploadModal.dropzoneHint")}
              </p>
            </button>

            {/* Upload Progress Bar */}
            {uploading && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-on-surface">
                    {t("files:uploadModal.uploadingProgress", {
                      current: Math.min(completedCount + 1, queuedFiles.length),
                      total: queuedFiles.length,
                    })}
                  </span>
                  <span className="font-mono font-semibold text-primary tabular-nums">
                    {completedCount} / {queuedFiles.length} ({progressPercent}%)
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={t("files:uploadModal.uploadingProgress", {
                    current: Math.min(completedCount + 1, queuedFiles.length),
                    total: queuedFiles.length,
                  })}
                  className="h-2 w-full rounded-full bg-surface-variant overflow-hidden"
                >
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(progressPercent, 8)}%` }}
                  />
                </div>
                <p className="text-caption text-on-surface-variant">
                  {t("files:uploadModal.keepOpenNotice")}
                </p>
              </div>
            )}

            {/* Selected Files List */}
            <QueuedFileList
              files={queuedFiles}
              uploading={uploading}
              locale={locale}
              removeLabel={t("files:uploadModal.removeFile")}
              onRemove={removeFile}
            />

            {error && (
              <div
                role="alert"
                className="mt-4 px-3.5 py-2.5 rounded-lg bg-error-container border border-error-border text-on-error-container flex items-start gap-2.5 text-sm"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
                <span>{error}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer */}
      {!success && (
        <div className="bg-surface px-6 py-4 border-t border-outline-variant flex items-center justify-end gap-2.5">
          <Button
            variant="ghost"
            onClick={handleClose}
            disabled={uploading}
            className="py-2 min-h-11 sm:min-h-0"
          >
            {t("common:actions.cancel")}
          </Button>
          <Button
            onClick={handleUpload}
            disabled={remainingCount === 0}
            loading={uploading}
            className="py-2 min-w-[120px] min-h-11 sm:min-h-0"
          >
            {uploading
              ? t("files:uploadModal.uploadingProgress", {
                  current: Math.min(completedCount + 1, queuedFiles.length),
                  total: queuedFiles.length,
                })
              : uploadActionLabel}
          </Button>
        </div>
      )}
    </Modal>
  );
};
