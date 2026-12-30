import type {
  BulkDeleteFilesResponse,
  BulkReprocessFilesResponse,
  FileListItem,
} from "@health-vitals/contracts";
import { getErrorStatus } from "@/utils/errors";
import { api } from "./client";

export interface FileUploadRequest {
  original_filename: string;
  size_bytes: number;
  content_type: string;
}

export interface UploadResponse {
  file_id: string;
  upload_url: string;
  expires_at: string;
}

export const filesApi = {
  listFiles: async (): Promise<FileListItem[]> => {
    try {
      const response = await api.get<{ files?: FileListItem[] }>("/v1/files");
      return response.data?.files ?? [];
    } catch (err: unknown) {
      if (getErrorStatus(err) === 404) {
        return [];
      }
      throw err;
    }
  },

  getUploadUrls: async (files: FileUploadRequest[]) => {
    // API response is { files: UploadResponse[] }
    const response = await api.post<{ files: UploadResponse[] }>("/v1/files/uploads", { files });
    return response.data;
  },

  uploadFileToUrl: async (url: string, file: File) => {
    // We use fetch here because S3 signed URLs are very sensitive to
    // automated headers or transforms.
    const response = await fetch(url, {
      method: "PUT",
      body: file,
      headers: {
        "Content-Type": file.type,
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to upload file: ${response.statusText}`);
    }
  },

  completeUpload: async (fileId: string) => {
    // API returns { file_id: string; status: string }
    const response = await api.post<{ file_id: string; status: string }>(
      `/v1/files/${fileId}/upload-complete`,
      {},
    );
    return response.data;
  },

  deleteFile: async (fileId: string) => {
    const response = await api.delete<{ file_id: string; deleted: boolean }>(`/v1/files/${fileId}`);
    return response.data;
  },

  bulkDeleteFiles: async (fileIds: string[]): Promise<BulkDeleteFilesResponse> => {
    const response = await api.post<BulkDeleteFilesResponse>("/v1/files/bulk-delete", {
      file_ids: fileIds,
    });
    return response.data;
  },

  bulkReprocessFiles: async (fileIds: string[]): Promise<BulkReprocessFilesResponse> => {
    const response = await api.post<BulkReprocessFilesResponse>("/v1/files/reprocess", {
      file_ids: fileIds,
    });
    return response.data;
  },
};
