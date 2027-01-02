import { describe, expect, it } from "bun:test";
import {
  type BiomarkerSeriesInput,
  classifyBiomarker,
  classifyClinicalStatus,
  getClinicalStatusTone,
  getLatestPoint,
  groupBiomarkersByProfile,
  normalizeBiomarkerToken,
  resolveCanonicalBiomarkerName,
  resolveHealthProfileId,
} from "./healthProfiles";

function makeSeries(
  canonical_name: string,
  points: Array<{
    date: string;
    value: number;
    reference_low?: number | null;
    reference_high?: number | null;
  }>,
  extra?: { unit?: string; loinc_code?: string | null; raw_name?: string | null },
): BiomarkerSeriesInput {
  return {
    canonical_name,
    unit: extra?.unit ?? "mg/dL",
    loinc_code: extra?.loinc_code,
    raw_name: extra?.raw_name,
    points: points.map((p) => ({
      date: p.date,
      value: p.value,
      reference_low: p.reference_low ?? null,
      reference_high: p.reference_high ?? null,
    })),
  };
}

describe("normalizeBiomarkerToken", () => {
  it("strips accents, lowercases, and collapses separators", () => {
    expect(normalizeBiomarkerToken("Ácido Úrico")).toBe("acido_urico");
    expect(normalizeBiomarkerToken("COLESTEROL NÃO-HDL")).toBe("colesterol_nao_hdl");
    expect(normalizeBiomarkerToken("  Taxa de Filtração Glomerular  ")).toBe(
      "taxa_de_filtracao_glomerular",
    );
  });
});

describe("resolveCanonicalBiomarkerName", () => {
  it("maps English and Portuguese observation aliases to canonical biomarker keys", () => {
    expect(resolveCanonicalBiomarkerName("Total Cholesterol")).toBe("total_cholesterol");
    expect(resolveCanonicalBiomarkerName("Colesterol Total")).toBe("total_cholesterol");
    expect(resolveCanonicalBiomarkerName("AST (SGOT)")).toBe("ast");
    expect(resolveCanonicalBiomarkerName("ALT (SGPT)")).toBe("alt");
    expect(resolveCanonicalBiomarkerName("TGO (AST)")).toBe("ast");
    expect(resolveCanonicalBiomarkerName("TGP (ALT)")).toBe("alt");
    expect(resolveCanonicalBiomarkerName("Estimated GFR")).toBe("estimated_gfr");
    expect(resolveCanonicalBiomarkerName("Unknown Custom Assay")).toBeNull();
    expect(resolveCanonicalBiomarkerName("   ")).toBeNull();
  });
});

describe("resolveHealthProfileId", () => {
  it("classifies lipid panel biomarkers in English, Portuguese, and by LOINC", () => {
    expect(resolveHealthProfileId({ canonical_name: "total_cholesterol" })).toBe("lipid");
    expect(resolveHealthProfileId({ canonical_name: "Colesterol LDL" })).toBe("lipid");
    expect(resolveHealthProfileId({ canonical_name: "Triglicerídeos" })).toBe("lipid");
    expect(resolveHealthProfileId({ canonical_name: "HDL" })).toBe("lipid");
    expect(resolveHealthProfileId({ canonical_name: "unknown_metric", loinc_code: "2571-8" })).toBe(
      "lipid",
    );
  });

  it("classifies metabolic biomarkers including HbA1c without misclassifying as hematology", () => {
    expect(resolveHealthProfileId({ canonical_name: "fasting_glucose" })).toBe("metabolic");
    expect(resolveHealthProfileId({ canonical_name: "Glicemia em Jejum" })).toBe("metabolic");
    expect(resolveHealthProfileId({ canonical_name: "hba1c" })).toBe("metabolic");
    expect(resolveHealthProfileId({ canonical_name: "Hemoglobina Glicada A1c" })).toBe("metabolic");
    expect(resolveHealthProfileId({ canonical_name: "Insulina" })).toBe("metabolic");
    expect(resolveHealthProfileId({ canonical_name: "HOMA-IR" })).toBe("metabolic");
    expect(resolveHealthProfileId({ canonical_name: "custom_code", loinc_code: "4548-4" })).toBe(
      "metabolic",
    );
  });

  it("classifies renal biomarkers across languages and LOINC codes", () => {
    expect(resolveHealthProfileId({ canonical_name: "creatinine" })).toBe("renal");
    expect(resolveHealthProfileId({ canonical_name: "Ureia" })).toBe("renal");
    expect(resolveHealthProfileId({ canonical_name: "BUN" })).toBe("renal");
    expect(resolveHealthProfileId({ canonical_name: "Ácido Úrico" })).toBe("renal");
    expect(resolveHealthProfileId({ canonical_name: "eGFR" })).toBe("renal");
    expect(resolveHealthProfileId({ canonical_name: "Taxa de Filtração Glomerular" })).toBe(
      "renal",
    );
    expect(resolveHealthProfileId({ canonical_name: "metric", loinc_code: " 62238-1 " })).toBe(
      "renal",
    );
  });

  it("classifies hepatic biomarkers across EN/PT abbreviations and full names", () => {
    expect(resolveHealthProfileId({ canonical_name: "ast" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "TGO (AST)" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "ALT/TGP" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "GGT" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "Bilirrubina Total" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "Fosfatase Alcalina" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "alkaline_phosphatase" })).toBe("hepatic");
    expect(resolveHealthProfileId({ canonical_name: "custom", loinc_code: "1975-2" })).toBe(
      "hepatic",
    );
    expect(resolveHealthProfileId({ canonical_name: "custom", loinc_code: "6768-6" })).toBe(
      "hepatic",
    );
  });

  it("classifies hematology biomarkers including differential counts", () => {
    expect(resolveHealthProfileId({ canonical_name: "hemoglobin" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "Hematócrito" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "Hemácias" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "RBC" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "WBC" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "Leucócitos Totais" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "Plaquetas" })).toBe("hematology");
    expect(resolveHealthProfileId({ canonical_name: "custom", loinc_code: "777-3" })).toBe(
      "hematology",
    );
  });

  it("prioritizes LOINC code over raw/canonical name and falls back to other", () => {
    expect(
      resolveHealthProfileId({
        canonical_name: "unrecognized_label",
        raw_name: "Dosagem de Creatinina",
      }),
    ).toBe("renal");
    expect(
      resolveHealthProfileId({
        canonical_name: "glucose",
        loinc_code: "2093-3",
      }),
    ).toBe("lipid");
    expect(resolveHealthProfileId({ canonical_name: "vitamin_d" })).toBe("other");
    expect(resolveHealthProfileId({ canonical_name: "TSH" })).toBe("other");
    expect(resolveHealthProfileId({ canonical_name: "   " })).toBe("other");
  });

  it("falls back to backend category when LOINC and name do not match", () => {
    expect(
      resolveHealthProfileId({
        canonical_name: "novel_hepatic_marker",
        category: "liver_function",
      }),
    ).toBe("hepatic");
    expect(
      resolveHealthProfileId({
        canonical_name: "novel_blood_marker",
        category: "hematology",
      }),
    ).toBe("hematology");
    expect(
      resolveHealthProfileId({
        canonical_name: "novel_lipid_marker",
        category: "lipid_panel",
      }),
    ).toBe("lipid");
    expect(
      resolveHealthProfileId({
        canonical_name: "novel_hormone_marker",
        category: "hormones",
      }),
    ).toBe("other");
  });
});

describe("classifyClinicalStatus", () => {
  it("classifies low, normal, high, and boundary equality inclusively", () => {
    expect(classifyClinicalStatus(69.9, 70, 99)).toBe("low");
    expect(classifyClinicalStatus(70, 70, 99)).toBe("normal");
    expect(classifyClinicalStatus(85, 70, 99)).toBe("normal");
    expect(classifyClinicalStatus(99, 70, 99)).toBe("normal");
    expect(classifyClinicalStatus(99.1, 70, 99)).toBe("high");
  });

  it("supports single-sided reference bounds", () => {
    expect(classifyClinicalStatus(39, 40, null)).toBe("low");
    expect(classifyClinicalStatus(40, 40, null)).toBe("normal");
    expect(classifyClinicalStatus(80, 40, null)).toBe("normal");

    expect(classifyClinicalStatus(150, null, 150)).toBe("normal");
    expect(classifyClinicalStatus(151, null, 150)).toBe("high");
  });

  it("returns unknown when reference range or value is missing or non-finite", () => {
    expect(classifyClinicalStatus(100, null, null)).toBe("unknown");
    expect(classifyClinicalStatus(100, undefined, undefined)).toBe("unknown");
    expect(classifyClinicalStatus(null, 70, 99)).toBe("unknown");
    expect(classifyClinicalStatus(Number.NaN, 70, 99)).toBe("unknown");
    expect(classifyClinicalStatus(Number.POSITIVE_INFINITY, 70, 99)).toBe("unknown");
    expect(classifyClinicalStatus(100, Number.NaN, Number.NaN)).toBe("unknown");
  });

  it("maps statuses to semantic Badge tones", () => {
    expect(getClinicalStatusTone("normal")).toBe("success");
    expect(getClinicalStatusTone("low")).toBe("error");
    expect(getClinicalStatusTone("high")).toBe("error");
    expect(getClinicalStatusTone("unknown")).toBe("neutral");
  });
});

describe("getLatestPoint and classifyBiomarker", () => {
  it("selects the chronologically latest point regardless of input order", () => {
    const latest = getLatestPoint([
      { date: "2025-03-10", value: 92, reference_low: 70, reference_high: 99 },
      { date: "2025-11-01", value: 112, reference_low: 70, reference_high: 99 },
      { date: "2025-06-15", value: 98, reference_low: 70, reference_high: 99 },
    ]);
    expect(latest?.date).toBe("2025-11-01");
    expect(latest?.value).toBe(112);
    expect(getLatestPoint([])).toBeNull();
  });

  it("falls back to prior non-null reference bounds when latest point omits them", () => {
    const classified = classifyBiomarker(
      makeSeries("ldl_cholesterol", [
        { date: "2025-01-10", value: 95, reference_low: 0, reference_high: 100 },
        { date: "2025-06-10", value: 120, reference_low: null, reference_high: null },
      ]),
    );
    expect(classified.refLow).toBe(0);
    expect(classified.refHigh).toBe(100);
    expect(classified.status).toBe("high");
  });
});

describe("groupBiomarkersByProfile", () => {
  it("returns empty array for empty input", () => {
    expect(groupBiomarkersByProfile([])).toEqual([]);
  });

  it("groups metrics into all 5 panels plus other fallback without dropping any series", () => {
    const seriesList: BiomarkerSeriesInput[] = [
      makeSeries("vitamin_d", [{ date: "2025-10-01", value: 32 }]),
      makeSeries("platelets", [
        { date: "2025-10-01", value: 220, reference_low: 150, reference_high: 450 },
      ]),
      makeSeries("ast", [{ date: "2025-10-01", value: 52, reference_low: 10, reference_high: 40 }]),
      makeSeries("creatinine", [
        { date: "2025-10-01", value: 0.9, reference_low: 0.7, reference_high: 1.3 },
      ]),
      makeSeries("fasting_glucose", [
        { date: "2025-10-01", value: 65, reference_low: 70, reference_high: 99 },
      ]),
      makeSeries("total_cholesterol", [
        { date: "2025-10-01", value: 185, reference_low: 125, reference_high: 200 },
      ]),
      makeSeries("custom_marker", [
        { date: "2025-10-01", value: 10, reference_low: 5, reference_high: 15 },
      ]),
    ];

    const groups = groupBiomarkersByProfile(seriesList);
    expect(groups.map((g) => g.id)).toEqual([
      "lipid",
      "metabolic",
      "renal",
      "hepatic",
      "hematology",
      "other",
    ]);

    const totalGrouped = groups.reduce((sum, g) => sum + g.biomarkers.length, 0);
    expect(totalGrouped).toBe(seriesList.length);

    expect(groups[0].overallStatus).toBe("normal");
    expect(groups[0].counts).toEqual({ total: 1, normal: 1, low: 0, high: 0, unknown: 0 });

    expect(groups[1].overallStatus).toBe("attention");
    expect(groups[1].counts).toEqual({ total: 1, normal: 0, low: 1, high: 0, unknown: 0 });

    expect(groups[3].overallStatus).toBe("attention");
    expect(groups[3].counts).toEqual({ total: 1, normal: 0, low: 0, high: 1, unknown: 0 });

    const otherGroup = groups[5];
    expect(otherGroup.biomarkers.map((b) => b.series.canonical_name)).toEqual([
      "vitamin_d",
      "custom_marker",
    ]);
    expect(otherGroup.counts).toEqual({ total: 2, normal: 1, low: 0, high: 0, unknown: 1 });
    expect(otherGroup.overallStatus).toBe("normal");
  });

  it("marks overallStatus as unknown when no biomarkers have reference ranges", () => {
    const groups = groupBiomarkersByProfile([
      makeSeries("vitamin_b12", [{ date: "2025-10-01", value: 420 }]),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].overallStatus).toBe("unknown");
    expect(groups[0].counts).toEqual({ total: 1, normal: 0, low: 0, high: 0, unknown: 1 });
  });
});
