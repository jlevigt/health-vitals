import { afterEach, describe, expect, it, mock } from "bun:test";
import type { FileListItem, TrendSeries } from "@health-vitals/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { dashboardApi } from "@/api/dashboard";
import { filesApi } from "@/api/files";
import { createQueryClient } from "@/api/queryClient";
import { DEFAULT_LANGUAGE, I18N_NAMESPACES, resources, type SupportedLanguage } from "@/i18n";
import { createUser, setupDom } from "@/test/dom";
import { HIDDEN_BIOMARKERS_STORAGE_KEY } from "./biomarkerSelection";
import { DashboardContent, DashboardPage } from "./DashboardPage";

setupDom();

const originalGetCategorySeries = dashboardApi.getCategorySeries;
const originalListFiles = filesApi.listFiles;

afterEach(() => {
  dashboardApi.getCategorySeries = originalGetCategorySeries;
  filesApi.listFiles = originalListFiles;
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

async function renderDashboardPage(
  language: SupportedLanguage = "en-US",
  initialEntries: string[] = ["/dashboard"],
) {
  const instance = await createTestI18n(language);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <I18nextProvider i18n={instance}>
          <DashboardPage />
        </I18nextProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardContent", () => {
  it("renders workbench split-pane index, sparklines, detail history, and extraction queue strip", async () => {
    const onExpandSeries = mock((_series: TrendSeries) => {});
    const data: TrendSeries[] = [
      {
        canonical_name: "total_cholesterol",
        unit: "mg/dL",
        points: [
          {
            date: "2025-01-10",
            value: 185,
            reference_low: 125,
            reference_high: 200,
            lab_name: "Quest Diagnostics",
            report_id: "rep-1",
            file_name: "Lipid_2025.pdf",
          },
          {
            date: "2025-06-10",
            value: 192,
            reference_low: 125,
            reference_high: 200,
            lab_name: "Fleury Medicina",
            report_id: "rep-2",
            file_name: "Lipid_2025_06.pdf",
          },
        ],
      },
      {
        canonical_name: "ast",
        unit: "U/L",
        points: [
          {
            date: "2025-06-10",
            value: 55,
            reference_low: 10,
            reference_high: 40,
            lab_name: "Fleury Medicina",
            report_id: "rep-2",
            file_name: "Hepatic_2025_06.pdf",
          },
        ],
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
    const files: FileListItem[] = [
      {
        id: "f-1",
        filename: "Pending_Lab_Dec_2026.pdf",
        status: "PROCESSING",
        created_at: "2026-12-31T10:00:00.000Z",
        processed_at: null,
      },
    ];

    const view = await renderDashboardContent({
      loading: false,
      hasError: false,
      isRetrying: false,
      data,
      files,
      onRetry: () => {},
      onExpandSeries,
    });

    expect(view.getByRole("heading", { name: "Clinical Health Profiles" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Lipid Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Hematology Profile" })).toBeTruthy();
    expect(view.getByRole("heading", { name: "Other Biomarkers" })).toBeTruthy();
    // Defaults to first out-of-range marker (AST)
    expect(view.getByRole("heading", { level: 2, name: "AST (SGOT)" })).toBeTruthy();
    expect(view.getByText("Hepatic_2025_06.pdf")).toBeTruthy();
    expect(view.getByText("Pending_Lab_Dec_2026.pdf")).toBeTruthy();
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
    expect(view.getByRole("searchbox", { name: "Search biomarkers" })).toBeTruthy();
    const user = createUser();
    await user.click(view.getAllByRole("button", { name: "Clear search & filter" })[0]);
    expect(onResetFilters).toHaveBeenCalledTimes(1);
  });
});

describe("DashboardPage (Biomarker Workbench)", () => {
  it("loads 'all' profiles, switches active biomarker detail pane, filters, and curates markers", async () => {
    const sampleSeries: TrendSeries[] = [
      {
        canonical_name: "ldl_cholesterol",
        unit: "mg/dL",
        category: "lipid_panel",
        loinc_code: "2089-1",
        points: [
          {
            date: "2026-05-18",
            value: 108,
            reference_low: 0,
            reference_high: 100,
            lab_name: "Quest Diagnostics",
            report_id: "rep-1",
            file_name: "Quest_May_2026.pdf",
          },
          {
            date: "2026-11-14",
            value: 118,
            reference_low: 0,
            reference_high: 100,
            lab_name: "Fleury Medicina",
            report_id: "rep-2",
            file_name: "Fleury_Nov_2026.pdf",
          },
        ],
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
        points: [
          {
            date: "2026-11-14",
            value: 44,
            reference_low: 7,
            reference_high: 40,
            lab_name: "Fleury Medicina",
            report_id: "rep-3",
            file_name: "Hepatic_Nov_2026.pdf",
          },
        ],
      },
    ];

    const getCategorySeries = mock(async (_category: string) => sampleSeries);
    const listFiles = mock(async (): Promise<FileListItem[]> => []);
    dashboardApi.getCategorySeries = getCategorySeries;
    filesApi.listFiles = listFiles;

    const user = createUser();
    const view = await renderDashboardPage();

    await waitFor(() => {
      expect(view.getByRole("heading", { name: "Lipid Profile" })).toBeTruthy();
      expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();
    });
    expect(getCategorySeries).toHaveBeenCalledWith("all");

    // Default active detail pane is first flagged biomarker (LDL Cholesterol)
    expect(view.getByRole("heading", { level: 2, name: "LDL Cholesterol" })).toBeTruthy();
    expect(view.getByText("Fleury_Nov_2026.pdf")).toBeTruthy();

    // Selecting ALT in index updates the right detail pane
    await user.click(view.getByRole("button", { name: /ALT \(SGPT\)/i }));
    expect(view.getByRole("heading", { level: 2, name: "ALT (SGPT)" })).toBeTruthy();
    expect(view.getByText("Hepatic_Nov_2026.pdf")).toBeTruthy();

    // Filter to in-range markers via the interactive In Range pill
    await user.click(view.getByRole("button", { name: /In Range/i }));
    expect(view.queryByText("LDL Cholesterol")).toBeNull();
    expect(view.getByRole("button", { name: /In range only/i })).toBeTruthy();

    // Filter to out-of-range markers only via the interactive summary pill
    await user.click(view.getByRole("button", { name: /Out of Range/i }));
    expect(view.queryByText("HDL Cholesterol")).toBeNull();
    expect(view.getByRole("button", { name: /Out of range only/i })).toBeTruthy();

    // Search to narrow further to ALT only
    const searchInput = view.getByRole("searchbox", { name: "Search biomarkers" });
    await user.type(searchInput, "ALT");
    expect(view.queryByRole("heading", { name: "Lipid Profile" })).toBeNull();
    expect(view.getByRole("heading", { name: "Hepatic Profile" })).toBeTruthy();

    // Reset search & attention filter
    await user.click(view.getByRole("button", { name: "Clear search" }));
    expect((searchInput as HTMLInputElement).value).toBe("");
    await user.click(view.getByRole("button", { name: /Tracked Biomarkers/i }));

    // Open mobile switcher sheet and select HDL Cholesterol
    await user.click(view.getByRole("button", { name: /Browse markers/i }));
    const sheetDialog = view.getByRole("dialog", { name: "Clinical Health Profiles" });
    expect(sheetDialog).toBeTruthy();
    await user.click(within(sheetDialog).getByRole("button", { name: /HDL Cholesterol/i }));
    expect(view.queryByRole("dialog", { name: "Clinical Health Profiles" })).toBeNull();
    expect(view.getByRole("heading", { level: 2, name: "HDL Cholesterol" })).toBeTruthy();

    // Open biomarker selector modal, toggle LDL, click Cancel -> discarded
    await user.click(view.getByRole("button", { name: /Select markers/i }));
    await user.click(view.getByRole("checkbox", { name: /LDL Cholesterol/i }));
    await user.click(view.getByRole("button", { name: "Cancel" }));
    expect(localStorage.getItem(HIDDEN_BIOMARKERS_STORAGE_KEY)).toBeNull();

    // Open biomarker selector modal and hide LDL Cholesterol, then click Done -> saved
    await user.click(view.getByRole("button", { name: /Select markers/i }));
    const ldlCheckbox = view.getByRole("checkbox", { name: /LDL Cholesterol/i });
    await user.click(ldlCheckbox);
    await user.click(view.getByRole("button", { name: "Done" }));

    expect(JSON.parse(localStorage.getItem(HIDDEN_BIOMARKERS_STORAGE_KEY) ?? "[]")).toEqual([
      "ldl_cholesterol",
    ]);

    // Typing a non-matching search keeps the searchbox mounted and clearing does not wipe hidden markers
    await user.type(searchInput, "xyznonexistent");
    expect(view.getByRole("heading", { name: "No matching biomarkers" })).toBeTruthy();
    expect(view.getByRole("searchbox", { name: "Search biomarkers" })).toBeTruthy();
    await user.click(view.getAllByRole("button", { name: "Clear search & filter" })[0]);
    expect(JSON.parse(localStorage.getItem(HIDDEN_BIOMARKERS_STORAGE_KEY) ?? "[]")).toEqual([
      "ldl_cholesterol",
    ]);
  });

  it("initializes selected marker from URL query parameters", async () => {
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
    ];
    dashboardApi.getCategorySeries = mock(async () => sampleSeries);
    filesApi.listFiles = mock(async () => []);

    const view = await renderDashboardPage("en-US", ["/dashboard?marker=hdl_cholesterol"]);
    await waitFor(() => {
      expect(view.getByRole("heading", { level: 2, name: "HDL Cholesterol" })).toBeTruthy();
    });
  });
});
