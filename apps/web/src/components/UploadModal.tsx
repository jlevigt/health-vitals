import { AlertCircle, CheckCircle2, FileText, Loader2, Upload, X } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { filesApi } from "@/api/files";
import { Button, Modal } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getLocalizedApiError } from "@/utils/errors";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

type QueuedFileStatus = "pending" | "uploading" | "uploaded" | "failed";

interface QueuedFile {
  id: string;
  file: File;
  status: QueuedFileStatus;
}

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadComplete: () => void;
  initialFiles?: File[] | null;
  onConsumeInitialFiles?: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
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
  removeLabel: string;
  onRemove: (id: string) => void;
}

const QueuedFileList: React.FC<QueuedFileListProps> = ({
  files,
  uploading,
  removeLabel,
  onRemove,
}) => {
  if (files.length === 0) {
    return null;
  }

  return (
    <div className="mt-4 max-h-44 overflow-y-auto space-y-2 pr-1">
      {files.map((entry) => {
        const isCompleted = entry.status === "uploaded";
        const isCurrent = entry.status === "uploading";
        const isFailed = entry.status === "failed";

        return (
          <div
            key={entry.id}
            className="flex items-center justify-between gap-3 px-3 py-2.5 bg-surface rounded-xl border border-outline-variant text-sm"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-primary-soft border border-primary-container text-primary flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface truncate">{entry.file.name}</p>
                <p className="text-caption text-on-surface-variant tabular-nums">
                  {formatFileSize(entry.file.size)}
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
                  className="p-1.5 rounded-lg text-on-surface-variant hover:text-error hover:bg-error-container transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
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
  const { t } = useTranslation(["files", "common"]);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearCloseTimer();
    };
  }, [clearCloseTimer]);

  const resetState = useCallback(() => {
    clearCloseTimer();
    setQueuedFiles([]);
    setError(null);
    setSuccess(false);
    setUploading(false);
    setIsDragOver(false);
  }, [clearCloseTimer]);

  const handleClose = () => {
    if (uploading) {
      return;
    }
    const hadUploadedFiles = queuedFiles.some((entry) => entry.status === "uploaded");
    if (hadUploadedFiles) {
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
          prev.map((item) => (item.id === entry.id ? { ...item, status: "uploading" } : item)),
        );

        await filesApi.uploadFileToUrl(config.upload_url, entry.file);
        await filesApi.completeUpload(config.file_id);

        setQueuedFiles((prev) =>
          prev.map((item) => (item.id === entry.id ? { ...item, status: "uploaded" } : item)),
        );
      }

      setSuccess(true);
      clearCloseTimer();
      closeTimerRef.current = window.setTimeout(() => {
        onUploadComplete();
        resetState();
        onClose();
      }, 1400);
    } catch (err: unknown) {
      if (currentFileId) {
        setQueuedFiles((prev) =>
          prev.map((item) => (item.id === currentFileId ? { ...item, status: "failed" } : item)),
        );
      }
      const reason = getLocalizedApiError(err, t, "files:uploadModal.uploadFailed");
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
          className="p-1.5"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      {/* Body */}
      <div className="p-6">
        {success ? (
          <div className="flex flex-col items-center justify-center py-8 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-success-container border border-success-border text-success flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-on-surface">
                {t("files:uploadModal.successTitle")}
              </h3>
              <p className="text-sm text-on-surface-variant">
                {t("files:uploadModal.successSubtitle")}
              </p>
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
                "w-full border-2 border-dashed rounded-2xl p-7 flex flex-col items-center justify-center text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                isDragOver
                  ? "border-primary bg-primary-soft"
                  : "border-outline bg-surface hover:border-primary hover:bg-primary-soft/50",
                uploading && "opacity-60 pointer-events-none",
              )}
            >
              <div
                className={cn(
                  "w-11 h-11 rounded-xl flex items-center justify-center mb-3 transition-colors",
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
                  <span className="font-semibold text-primary tabular-nums">
                    {completedCount} / {queuedFiles.length} ({progressPercent}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-surface-variant overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(progressPercent, 8)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Selected Files List */}
            <QueuedFileList
              files={queuedFiles}
              uploading={uploading}
              removeLabel={t("files:uploadModal.removeFile")}
              onRemove={removeFile}
            />

            {error && (
              <div
                role="alert"
                className="mt-4 px-3.5 py-2.5 rounded-xl bg-error-container border border-error-border text-on-error-container flex items-start gap-2.5 text-sm"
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
          <Button variant="ghost" onClick={handleClose} disabled={uploading} className="py-2">
            {t("common:actions.cancel")}
          </Button>
          <Button
            onClick={handleUpload}
            disabled={remainingCount === 0}
            loading={uploading}
            className="py-2 min-w-[120px]"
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
