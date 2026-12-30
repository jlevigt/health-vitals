import type {
  ListObservationsQuery,
  ListObservationsResponse,
  ListReportsQuery,
  ListReportsResponse,
  ObservationDTO,
  PaginationQuery,
  ReportDTO,
} from "@health-vitals/contracts";
import { api } from "./client";

function buildPaginationQueryString(params?: PaginationQuery): string {
  if (!params) {
    return "";
  }
  const search = new URLSearchParams();
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.cursor) {
    search.set("cursor", params.cursor);
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const reportsApi = {
  listReportsPage: async (params?: ListReportsQuery): Promise<ListReportsResponse> => {
    const response = await api.get<ListReportsResponse | ReportDTO[]>(
      `/v1/reports${buildPaginationQueryString(params)}`,
    );
    if (Array.isArray(response.data)) {
      return { reports: response.data, next_cursor: null, has_more: false };
    }
    return response.data;
  },

  listReports: async (): Promise<ReportDTO[]> => {
    const page = await reportsApi.listReportsPage();
    return page.reports;
  },

  listObservationsPage: async (
    reportId: string,
    params?: ListObservationsQuery,
  ): Promise<ListObservationsResponse> => {
    const response = await api.get<ListObservationsResponse | ObservationDTO[]>(
      `/v1/reports/${reportId}/observations${buildPaginationQueryString(params)}`,
    );
    if (Array.isArray(response.data)) {
      return { observations: response.data, next_cursor: null, has_more: false };
    }
    return response.data;
  },

  listObservations: async (reportId: string): Promise<ObservationDTO[]> => {
    const page = await reportsApi.listObservationsPage(reportId);
    return page.observations;
  },
};
