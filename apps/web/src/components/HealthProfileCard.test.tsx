import { describe, expect, it, mock } from "bun:test";
import type { TrendSeries } from "@health-vitals/contracts";
import { render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { DEFAULT_LANGUAGE, I18N_NAMESPACES, resources, type SupportedLanguage } from "@/i18n";
import { groupBiomarkersByProfile } from "@/pages/dashboard/healthProfiles";
import { createUser, setupDom } from "@/test/dom";
import { HealthProfileCard } from "./HealthProfileCard";
import { TrendSparkline } from "./TrendSparkline";

setupDom();

async function renderWithI18n(ui: React.ReactElement, language: SupportedLanguage = "en-US") {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: DEFAULT_LANGUAGE,
    ns: [...I18N_NAMESPACES],
    defaultNS: "common",
    interpolation: { escapeValue: false },
  });
  return render(<I18nextProvider i18n={instance}>{ui}</I18nextProvider>);
}

describe("HealthProfileCard", () => {
  it("renders profile heading, biomarker counts, status badges, and accessible sparklines", async () => {
    const user = createUser();
    const onSelectSeries = mock((_series: TrendSeries) => {});

    const [group] = groupBiomarkersByProfile([
      {
        canonical_name: "total_cholesterol",
        unit: "mg/dL",
        points: [
          { date: "2025-01-10", value: 180, reference_low: 125, reference_high: 200 },
          { date: "2025-06-10", value: 190, reference_low: 125, reference_high: 200 },
        ],
      },
      {
        canonical_name: "ldl_cholesterol",
        unit: "mg/dL",
        points: [
          { date: "2025-01-10", value: 95, reference_low: 0, reference_high: 100 },
          { date: "2025-06-10", value: 132, reference_low: 0, reference_high: 100 },
        ],
      },
      {
        canonical_name: "hdl_cholesterol",
        unit: "mg/dL",
        points: [{ date: "2025-06-10", value: 34, reference_low: 40, reference_high: 60 }],
      },
    ]);

    const view = await renderWithI18n(
      <HealthProfileCard group={group} onSelectSeries={onSelectSeries} />,
      "en-US",
    );

    expect(view.getByRole("heading", { name: "Lipid Profile" })).toBeTruthy();
    expect(view.getByText("3 biomarkers")).toBeTruthy();
    expect(view.getByText("2 out of range")).toBeTruthy();

    expect(view.getByText("Normal")).toBeTruthy();
    expect(view.getByText("High")).toBeTruthy();
    expect(view.getByText("Low")).toBeTruthy();

    const sparklines = view.getAllByRole("img");
    expect(sparklines).toHaveLength(3);
    expect(sparklines[0].getAttribute("aria-label")).toContain("Total Cholesterol");
    expect(sparklines[0].getAttribute("aria-label")).toContain("Normal");
    expect(sparklines[1].getAttribute("aria-label")).toContain("High");
    expect(sparklines[2].getAttribute("aria-label")).toContain("Low");

    const ldlButton = view.getByRole("button", { name: /LDL Cholesterol/i });
    expect(ldlButton.getAttribute("type")).toBe("button");
    await user.click(ldlButton);
    expect(onSelectSeries).toHaveBeenCalledTimes(1);
    expect(onSelectSeries.mock.calls[0][0].canonical_name).toBe("ldl_cholesterol");
  });

  it("renders all-in-range badge when all biomarkers are normal", async () => {
    const [group] = groupBiomarkersByProfile([
      {
        canonical_name: "creatinine",
        unit: "mg/dL",
        points: [{ date: "2025-06-10", value: 1.0, reference_low: 0.7, reference_high: 1.3 }],
      },
    ]);

    const view = await renderWithI18n(<HealthProfileCard group={group} />, "en-US");
    expect(view.getByRole("heading", { name: "Renal Profile" })).toBeTruthy();
    expect(view.getByText("1 biomarker")).toBeTruthy();
    expect(view.getByText("All in range")).toBeTruthy();
  });

  it("renders unknown status badge in pt-BR when no reference range is available", async () => {
    const [group] = groupBiomarkersByProfile([
      {
        canonical_name: "vitamin_d",
        unit: "ng/mL",
        points: [{ date: "2025-06-10", value: 38, reference_low: null, reference_high: null }],
      },
    ]);

    const view = await renderWithI18n(<HealthProfileCard group={group} />, "pt-BR");
    expect(view.getByRole("heading", { name: "Outros Biomarcadores" })).toBeTruthy();
    expect(view.getByText("Sem referência")).toBeTruthy();
    expect(view.getByText("Indeterminado")).toBeTruthy();
  });
});

describe("TrendSparkline", () => {
  it("renders a dashed baseline when there are no points", async () => {
    const view = await renderWithI18n(
      <TrendSparkline points={[]} label="Glucose" status="unknown" />,
      "en-US",
    );
    const svg = view.getByRole("img");
    expect(svg.querySelector("line")).not.toBeNull();
    expect(svg.querySelector("polyline")).toBeNull();
    expect(svg.querySelector("circle")).toBeNull();
    expect(svg.getAttribute("aria-label")).toBe("Glucose trend with 0 readings, status Unknown");
  });

  it("renders a reference band and single dot for one-point series", async () => {
    const view = await renderWithI18n(
      <TrendSparkline
        points={[{ date: "2025-06-10", value: 90, reference_low: 70, reference_high: 99 }]}
        label="Glucose"
        status="normal"
        refLow={70}
        refHigh={99}
      />,
      "en-US",
    );
    const svg = view.getByRole("img");
    expect(svg.querySelector("rect")).not.toBeNull();
    expect(svg.querySelector("polyline")).toBeNull();
    expect(svg.querySelector("circle")).not.toBeNull();
    expect(svg.getAttribute("aria-label")).toBe("Glucose trend with 1 reading, status Normal");
  });

  it("renders a polyline and latest dot for multi-point series", async () => {
    const view = await renderWithI18n(
      <TrendSparkline
        points={[
          { date: "2025-06-10", value: 110, reference_low: 70, reference_high: 99 },
          { date: "2025-01-10", value: 85, reference_low: 70, reference_high: 99 },
        ]}
        label="Glucose"
        status="high"
        refLow={70}
        refHigh={99}
      />,
      "en-US",
    );
    const svg = view.getByRole("img");
    expect(svg.querySelector("polyline")).not.toBeNull();
    expect(svg.querySelector("circle")).not.toBeNull();
    expect(svg.getAttribute("aria-label")).toBe("Glucose trend with 2 readings, status High");
  });
});
