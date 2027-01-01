import { afterEach, describe, expect, it, mock } from "bun:test";
import type { TrendSeries } from "@health-vitals/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { dashboardApi } from "@/api/dashboard";
import { createQueryClient } from "@/api/queryClient";
import { DEFAULT_LANGUAGE, I18N_NAMESPACES, resources, type SupportedLanguage } from "@/i18n";
import { createUser, setupDom } from "@/test/dom";
import { HIDDEN_BIOMARKERS_STORAGE_KEY } from "./biomarkerSelection";
import { DashboardContent, DashboardPage } from "./DashboardPage";

setupDom();

const originalGetCategorySeries = dashboardApi.getCategorySeries;

afterEach(() => {
  dashboardApi.getCategorySeries = originalGetCategorySeries;
  localStorage.clear();
});

async function createTestI18n(language: SupportedLanguage = "en-US") {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: DEFAULT_LANGUAGE,
    ns: [...I18N_NAMESPACES],
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });
  return instance;
}

async function renderDashboardContent(
  props: React.ComponentProps<typeof DashboardContent>,
  language: SupportedLanguage = "en-US",
) {
  const instance = await createTestI18n(language);
  return render(
    <MemoryRouter>
      <I18nextProvider i18n={instance}>
        <DashboardContent {...props} />
      </I18nextProvider>
    </MemoryRouter>,
  );
}

async function renderDashboardPage(language: SupportedLanguage = "en-US") {
  const instance = await createTestI18n(language);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <I18nextProvider i18n={instance}>
          <DashboardPage />
        </I18nextProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardContent", () => {
  it("renders grouped health profile cards, status badges, and sparklines for mixed biomarkers", async () => {
    const onExpandSeries = mock((_series: TrendSeries) => {});
    const data: TrendSeries[] = [
      {
        canonical_name: "total_cholesterol",
        unit: "mg/dL",
        points: [
          { date: "2025-01-10", value: 185, reference_low: 125, reference_high: 200 },
          { date: "2025-06-10", value: 192, reference_low: 125, reference_high: 200 },
        ],
      },
      {
        canonical_name: "ast",
        unit: "U/L",
        points: [{ date: "2025-06-10", value: 55, reference_low: 10, reference_high: 40 }],
      },
      {
        canonical_name: "hemoglobin",
        unit: "g/dL",
        points: [{ date: "2025-06-10", value: 12.1, reference_low: 13.5, reference_high: 17.5 }],
      },
      {
        canonical_name: "vitamin_d",
        unit: "ng/mL",
        points: [{ date: "2025-06-10", value: 34, reference_low: null, reference_high: null }],
      },
    ];

    const view = await renderDashboardContent({
      loading: false,
      hasError: false,
      isRetrying: false,
      data,
      onRetry: () => {},
      onExpandSeries,
    });

    expect(view.getByRole("heading", { name: "Clinical Health Profiles" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Lipid Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Hematology Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Other Biomarkers" })).toBeTruthy();

    expect(view.getAllByRole("img")).toHaveLength(4);
  });

  it("renders loading skeleton state", async () => {
    const view = await renderDashboardContent({
      loading: true,
      hasError: false,
      isRetrying: false,
      data: [],
      onRetry: () => {},
      onExpandSeries: () => {},
    });
    expect(view.getByRole("status", { name: "Updating trends..." })).toBeTruthy();
  });

  it("renders error state", async () => {
    const view = await renderDashboardContent({
      loading: false,
      hasError: true,
      isRetrying: false,
      data: [],
      onRetry: () => {},
      onExpandSeries: () => {},
    });
    expect(view.getByRole("heading", { name: "Data Unavailable" })).toBeTruthy();
  });

  it("renders empty state", async () => {
    const view = await renderDashboardContent({
      loading: false,
      hasError: false,
      isRetrying: false,
      data: [],
      onRetry: () => {},
      onExpandSeries: () => {},
    });
    expect(view.getByRole("heading", { name: "No trends found" })).toBeTruthy();
  });

  it("renders filtered empty state when markers exist but all are filtered out", async () => {
    const onResetFilters = mock(() => {});
    const view = await renderDashboardContent({
      loading: false,
      hasError: false,
      isRetrying: false,
      data: [],
      totalCount: 4,
      onResetFilters,
      onRetry: () => {},
      onExpandSeries: () => {},
    });

    expect(view.getByRole("heading", { name: "No matching biomarkers" })).toBeTruthy();
    const user = createUser();
    await user.click(view.getByRole("button", { name: "Reset filters" }));
    expect(onResetFilters).toHaveBeenCalledTimes(1);
  });
});

describe("DashboardPage (expanded profiles & biomarker selection)", () => {
  it("loads 'all' profiles by default, filters by attention and search, and curates markers via modal", async () => {
    const sampleSeries: TrendSeries[] = [
      {
        canonical_name: "ldl_cholesterol",
        unit: "mg/dL",
        category: "lipid_panel",
        points: [{ date: "2026-11-14", value: 118, reference_low: 0, reference_high: 100 }],
      },
      {
        canonical_name: "hdl_cholesterol",
        unit: "mg/dL",
        category: "lipid_panel",
        points: [{ date: "2026-11-14", value: 56, reference_low: 40, reference_high: 60 }],
      },
      {
        canonical_name: "alt",
        unit: "U/L",
        category: "liver_function",
        points: [{ date: "2026-11-14", value: 44, reference_low: 7, reference_high: 40 }],
      },
    ];

    const getCategorySeries = mock(async (_category: string) => sampleSeries);
    dashboardApi.getCategorySeries = getCategorySeries;

    const user = createUser();
    const view = await renderDashboardPage();

    await waitFor(() => {
      expect(view.getByRole("heading", { name: "Lipid Profile" })).toBeTruthy();
      expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();
    });
    expect(getCategorySeries).toHaveBeenCalledWith("all");

    // Filter to out-of-range markers only
    await user.click(view.getByRole("button", { name: "Needs attention" }));
    expect(view.getByRole("heading", { name: "Lipid Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();
    expect(view.queryByText("HDL Cholesterol")).toBeNull();

    // Search to narrow further to ALT only
    const searchInput = view.getByRole("searchbox", { name: "Search biomarkers" });
    await user.type(searchInput, "ALT");
    expect(view.queryByRole("heading", { name: "Lipid Profile" })).toBeNull();
    expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();

    // Reset search & attention filter
    await user.clear(searchInput);
    await user.click(view.getByRole("button", { name: "All markers" }));

    // Open biomarker selector modal and hide LDL Cholesterol
    await user.click(view.getByRole("button", { name: /Select markers/i }));
    const ldlCheckbox = view.getByRole("checkbox", { name: /LDL Cholesterol/i });
    await user.click(ldlCheckbox);
    await user.click(view.getByRole("button", { name: "Done" }));

    expect(JSON.parse(localStorage.getItem(HIDDEN_BIOMARKERS_STORAGE_KEY) ?? "[]")).toEqual([
      "ldl_cholesterol",
    ]);
    expect(view.getByText("1 hidden")).toBeTruthy();
  });
});
