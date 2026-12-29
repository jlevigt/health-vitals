import type { ObservationDTO, ReportDTO } from "@health-vitals/contracts";
import { api } from "./client";

export const reportsApi = {
  listReports: async (): Promise<ReportDTO[]> => {
    const response = await api.get<ReportDTO[]>("/reports");
    return response.data;
  },

  listObservations: async (reportId: string): Promise<ObservationDTO[]> => {
    const response = await api.get<ObservationDTO[]>(`/reports/${reportId}/observations`);
    return response.data;
  },
};
