import { describe, expect, it, mock } from "bun:test";
import type { TrendSeries } from "@health-vitals/contracts";
import { render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { DEFAULT_LANGUAGE, I18N_NAMESPACES, resources, type SupportedLanguage } from "@/i18n";
import { setupDom } from "@/test/dom";
import { DashboardContent } from "./DashboardPage";

setupDom();

async function renderDashboardContent(
  props: React.ComponentProps<typeof DashboardContent>,
  language: SupportedLanguage = "en-US",
) {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: DEFAULT_LANGUAGE,
    ns: [...I18N_NAMESPACES],
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });
  return render(
    <MemoryRouter>
      <I18nextProvider i18n={instance}>
        <DashboardContent {...props} />
      </I18nextProvider>
    </MemoryRouter>,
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
});
