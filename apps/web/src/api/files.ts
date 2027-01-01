import type {
  BulkDeleteFilesResponse,
  BulkReprocessFilesResponse,
  FileListItem,
  ListFilesQuery,
  ListFilesResponse,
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

function buildFilesQueryString(params?: ListFilesQuery): string {
  if (!params) {
    return "";
  }
  const search = new URLSearchParams();
  if (params.status) {
    search.set("status", params.status);
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const filesApi = {
  listFilesPage: async (params?: ListFilesQuery): Promise<ListFilesResponse> => {
    try {
      const response = await api.get<{
        files?: FileListItem[];
        next_cursor?: string | null;
        has_more?: boolean;
      }>(`/v1/files${buildFilesQueryString(params)}`);
      return {
        files: response.data?.files ?? [],
        next_cursor: response.data?.next_cursor ?? null,
        has_more: response.data?.has_more ?? false,
      };
    } catch (err: unknown) {
      if (getErrorStatus(err) === 404) {
        return { files: [], next_cursor: null, has_more: false };
      }
      throw err;
    }
  },

  listFiles: async (): Promise<FileListItem[]> => {
    const page = await filesApi.listFilesPage();
    return page.files;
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
        "Content-Type": file.type || "application/pdf",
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
