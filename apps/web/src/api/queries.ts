import type { DashboardCategory, FileListItem, ListFilesResponse } from "@health-vitals/contracts";
import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { dashboardApi } from "./dashboard";
import { filesApi } from "./files";
import { queryKeys, shouldPollFiles } from "./queryKeys";
import { reportsApi } from "./reports";

export async function invalidateFileDependentQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.files.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
  ]);
}

export function useFilesQuery() {
  return useQuery({
    queryKey: queryKeys.files.list(),
    queryFn: filesApi.listFiles,
    refetchInterval: (query) => shouldPollFiles(query.state.data),
  });
}

export function useFilesInfiniteQuery() {
  return useInfiniteQuery({
    queryKey: queryKeys.files.paginated(),
    queryFn: ({ pageParam }) =>
      filesApi.listFilesPage(pageParam ? { cursor: pageParam } : undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.has_more && lastPage.next_cursor ? lastPage.next_cursor : undefined,
    refetchInterval: (query) =>
      shouldPollFiles(query.state.data?.pages.flatMap((page) => page.files)),
  });
}

function updateInfiniteFilesCache(
  prev: InfiniteData<ListFilesResponse> | undefined,
  updater: (files: FileListItem[]) => FileListItem[] | undefined,
): InfiniteData<ListFilesResponse> | undefined {
  if (!prev) {
    return prev;
  }
  return {
    ...prev,
    pages: prev.pages.map((page) => ({
      ...page,
      files: updater(page.files) ?? page.files,
    })),
  };
}

export function removeFilesFromCache(
  prev: FileListItem[] | undefined,
  deletedIds: readonly string[],
): FileListItem[] | undefined {
  if (!prev || deletedIds.length === 0) {
    return prev;
  }
  const deletedSet = new Set(deletedIds);
  return prev.filter((item) => !deletedSet.has(item.id));
}

export function markFilesQueuedInCache(
  prev: FileListItem[] | undefined,
  queuedIds: readonly string[],
): FileListItem[] | undefined {
  if (!prev || queuedIds.length === 0) {
    return prev;
  }
  const queuedSet = new Set(queuedIds);
  return prev.map((item) =>
    queuedSet.has(item.id) ? { ...item, status: "QUEUED", processed_at: null } : item,
  );
}

export function useDeleteFileMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (fileId: string) => filesApi.deleteFile(fileId),
    onSuccess: (_data, fileId) => {
      queryClient.setQueryData<FileListItem[]>(queryKeys.files.list(), (prev) =>
        removeFilesFromCache(prev, [fileId]),
      );
      queryClient.setQueryData<InfiniteData<ListFilesResponse>>(
        queryKeys.files.paginated(),
        (prev) => updateInfiniteFilesCache(prev, (files) => removeFilesFromCache(files, [fileId])),
      );
      void invalidateFileDependentQueries(queryClient);
    },
  });
}

export function useBulkDeleteFilesMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (fileIds: string[]) => filesApi.bulkDeleteFiles(fileIds),
    onSuccess: (data) => {
      queryClient.setQueryData<FileListItem[]>(queryKeys.files.list(), (prev) =>
        removeFilesFromCache(prev, data.deleted_ids),
      );
      queryClient.setQueryData<InfiniteData<ListFilesResponse>>(
        queryKeys.files.paginated(),
        (prev) =>
          updateInfiniteFilesCache(prev, (files) => removeFilesFromCache(files, data.deleted_ids)),
      );
      void invalidateFileDependentQueries(queryClient);
    },
  });
}

export function useBulkReprocessFilesMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (fileIds: string[]) => filesApi.bulkReprocessFiles(fileIds),
    onSuccess: (data) => {
      queryClient.setQueryData<FileListItem[]>(queryKeys.files.list(), (prev) =>
        markFilesQueuedInCache(prev, data.queued_ids),
      );
      queryClient.setQueryData<InfiniteData<ListFilesResponse>>(
        queryKeys.files.paginated(),
        (prev) =>
          updateInfiniteFilesCache(prev, (files) => markFilesQueuedInCache(files, data.queued_ids)),
      );
      void invalidateFileDependentQueries(queryClient);
    },
  });
}

export function useReportsQuery() {
  return useQuery({
    queryKey: queryKeys.reports.list(),
    queryFn: reportsApi.listReports,
  });
}

export function useReportObservationsQuery(reportId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.reports.observations(reportId),
    queryFn: () => reportsApi.listObservations(reportId),
    enabled,
  });
}

export function useDashboardQuery(category: DashboardCategory) {
  return useQuery({
    queryKey: queryKeys.dashboard.category(category),
    queryFn: () => dashboardApi.getCategorySeries(category),
  });
}
