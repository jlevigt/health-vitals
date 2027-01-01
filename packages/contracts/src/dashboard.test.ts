import { describe, expect, it } from "bun:test";
import {
  DASHBOARD_CATEGORIES,
  dashboardCategorySchema,
  dashboardResponseSchema,
  trendPointSchema,
  trendSeriesSchema,
} from "./dashboard.ts";

describe("dashboard contracts", () => {
  it("accepts all supported dashboard categories and rejects unknown categories", () => {
    for (const category of DASHBOARD_CATEGORIES) {
      expect(dashboardCategorySchema.safeParse(category).success).toBe(true);
    }
    expect(DASHBOARD_CATEGORIES).toEqual([
      "all",
      "lipid_panel",
      "glucose_metabolism",
      "renal_function",
      "liver_function",
      "hematology",
      "hormones",
      "blood_pressure",
      "other",
    ]);
    expect(dashboardCategorySchema.safeParse("cardiology").success).toBe(false);
    expect(dashboardCategorySchema.safeParse("").success).toBe(false);
  });

  it("keeps optional provenance and classification metadata backward-compatible", () => {
    const legacyPoint = trendPointSchema.parse({
      date: "2026-11-14",
      value: 92,
      reference_low: 0,
      reference_high: 100,
    });
    expect(legacyPoint.report_id).toBeUndefined();
    expect(legacyPoint.lab_name).toBeUndefined();
    expect(legacyPoint.file_name).toBeUndefined();

    const legacySeries = trendSeriesSchema.parse({
      canonical_name: "ldl_cholesterol",
      unit: "mg/dL",
      points: [legacyPoint],
    });
    expect(legacySeries.category).toBeUndefined();
    expect(legacySeries.loinc_code).toBeUndefined();
    expect(legacySeries.raw_name).toBeUndefined();

    const legacyResponse = dashboardResponseSchema.parse({
      category: "lipid_panel",
      series: [legacySeries],
    });
    expect(legacyResponse.series).toHaveLength(1);
  });

  it("accepts enriched provenance and classification metadata on points and series", () => {
    const enriched = dashboardResponseSchema.parse({
      category: "all",
      series: [
        {
          canonical_name: "ldl_cholesterol",
          unit: "mg/dL",
          category: "lipid_panel",
          loinc_code: "13457-7",
          raw_name: "Colesterol LDL",
          points: [
            {
              date: "2026-11-14",
              value: 118,
              reference_low: 0,
              reference_high: 100,
              report_id: "rep-123",
              lab_name: "Fleury Medicina",
              file_name: "Exame_Perfil_Lipidico_Nov_2026.pdf",
            },
            {
              date: "2026-05-04",
              value: 95,
              reference_low: 0,
              reference_high: 100,
              report_id: "rep-122",
              lab_name: null,
              file_name: "Lab_Report_May_2026.pdf",
            },
          ],
        },
      ],
    });

    expect(enriched.category).toBe("all");
    expect(enriched.series[0]?.category).toBe("lipid_panel");
    expect(enriched.series[0]?.loinc_code).toBe("13457-7");
    expect(enriched.series[0]?.raw_name).toBe("Colesterol LDL");
    expect(enriched.series[0]?.points[0]?.report_id).toBe("rep-123");
    expect(enriched.series[0]?.points[0]?.lab_name).toBe("Fleury Medicina");
    expect(enriched.series[0]?.points[0]?.file_name).toBe("Exame_Perfil_Lipidico_Nov_2026.pdf");
    expect(enriched.series[0]?.points[1]?.lab_name).toBeNull();
  });
});
