import type { DashboardCategory, FileListItem } from "@health-vitals/contracts";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

export function useDeleteFileMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (fileId: string) => filesApi.deleteFile(fileId),
    onSuccess: (_data, fileId) => {
      queryClient.setQueryData<FileListItem[]>(queryKeys.files.list(), (prev) =>
        prev ? prev.filter((item) => item.id !== fileId) : prev,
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
