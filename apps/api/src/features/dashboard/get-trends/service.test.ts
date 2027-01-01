import { describe, expect, it, mock } from "bun:test";
import type { Database } from "@health-vitals/platform";
import { GetTrendsService } from "./service.ts";

describe("GetTrendsService (biomarker series merging)", () => {
  it("merges legacy Portuguese and English duplicate canonical names into one chronological series", async () => {
    const db = {
      query: mock(async () => ({
        rows: [
          {
            canonical_name: "hdl",
            raw_name: "HDL",
            unit: "mg/dL",
            collection_date: new Date("2024-02-22T00:00:00.000Z"),
            normalized_value: "52",
            reference_low: "40",
            reference_high: "60",
          },
          {
            canonical_name: "colesterol_hdl",
            raw_name: "Colesterol HDL",
            unit: "mg/dL",
            collection_date: new Date("2026-11-14T00:00:00.000Z"),
            normalized_value: "58",
            reference_low: "40",
            reference_high: "60",
          },
          {
            canonical_name: "ldl",
            raw_name: "LDL",
            unit: "mg/dL",
            collection_date: new Date("2024-02-22T00:00:00.000Z"),
            normalized_value: "110",
            reference_low: "0",
            reference_high: "100",
          },
          {
            canonical_name: "colesterol_ldl",
            raw_name: "Colesterol LDL",
            unit: "mg/dL",
            collection_date: new Date("2026-11-14T00:00:00.000Z"),
            normalized_value: "92",
            reference_low: "0",
            reference_high: "100",
          },
        ],
      })),
    } as unknown as Database;

    const service = new GetTrendsService(db);
    const response = await service.execute("user-1", "lipid_panel");

    expect(response.series).toHaveLength(2);

    const hdl = response.series.find((s) => s.canonical_name === "hdl_cholesterol");
    expect(hdl?.points).toHaveLength(2);
    expect(hdl?.points[0]?.value).toBe(52);
    expect(hdl?.points[1]?.value).toBe(58);

    const ldl = response.series.find((s) => s.canonical_name === "ldl_cholesterol");
    expect(ldl?.points).toHaveLength(2);
    expect(ldl?.points[0]?.value).toBe(110);
    expect(ldl?.points[1]?.value).toBe(92);
  });

  it("queries across all categories with LEFT JOIN when category is 'all'", async () => {
    const query = mock(async (_sql: string, _params: unknown[]) => ({
      rows: [
        {
          canonical_name: "ldl_cholesterol",
          raw_name: "Colesterol LDL",
          unit: "mg/dL",
          category_code: "lipid_panel",
          report_id: "rep-1",
          lab_name: "Fleury Medicina",
          file_name: "Exame_Nov_2026.pdf",
          collection_date: "2026-11-14",
          normalized_value: "118",
          reference_low: "0",
          reference_high: "100",
        },
        {
          canonical_name: "alt",
          raw_name: "TGP (ALT)",
          unit: "U/L",
          category_code: "liver_function",
          report_id: "rep-1",
          lab_name: "Fleury Medicina",
          file_name: "Exame_Nov_2026.pdf",
          collection_date: "2026-11-14",
          normalized_value: "46",
          reference_low: "7",
          reference_high: "40",
        },
      ],
    }));
    const service = new GetTrendsService({ query } as unknown as Database);

    const response = await service.execute("user-1", "all");

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("LEFT JOIN observation_categories oc");
    expect(sql).not.toContain("AND oc.code = $2");
    expect(params).toEqual(["user-1"]);

    expect(response.category).toBe("all");
    expect(response.series).toHaveLength(2);

    const ldl = response.series.find((s) => s.canonical_name === "ldl_cholesterol");
    expect(ldl?.category).toBe("lipid_panel");
    expect(ldl?.loinc_code).toBe("2089-1");
    expect(ldl?.raw_name).toBe("Colesterol LDL");
    expect(ldl?.points[0]).toEqual({
      date: "2026-11-14",
      value: 118,
      reference_low: 0,
      reference_high: 100,
      report_id: "rep-1",
      lab_name: "Fleury Medicina",
      file_name: "Exame_Nov_2026.pdf",
    });

    const alt = response.series.find((s) => s.canonical_name === "alt");
    expect(alt?.category).toBe("liver_function");
    expect(alt?.points[0]?.report_id).toBe("rep-1");
  });
});
