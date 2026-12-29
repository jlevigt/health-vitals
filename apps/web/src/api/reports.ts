import type { ObservationDTO, ReportDTO } from "@health-vitals/contracts";
import { api } from "./client";

export const reportsApi = {
  listReports: async (): Promise<ReportDTO[]> => {
    const response = await api.get<ReportDTO[]>("/v1/reports");
    return response.data;
  },

  listObservations: async (reportId: string): Promise<ObservationDTO[]> => {
    const response = await api.get<ObservationDTO[]>(`/v1/reports/${reportId}/observations`);
    return response.data;
  },
};
