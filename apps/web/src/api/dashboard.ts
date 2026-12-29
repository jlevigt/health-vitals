import type { DashboardCategory, DashboardResponse, TrendSeries } from "@health-vitals/contracts";
import { api } from "./client";

export const dashboardApi = {
  getCategorySeries: async (category: DashboardCategory): Promise<TrendSeries[]> => {
    const response = await api.get<DashboardResponse>(`/v1/dashboard/${category}`);
    return response.data.series;
  },
};
