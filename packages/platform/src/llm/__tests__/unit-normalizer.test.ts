import { describe, expect, it } from "bun:test";
import type { LLMObservation } from "@health-vitals/contracts";
import { createLogger } from "../../logger/index.ts";
import {
  canonicalizeUnitString,
  computeClinicalInterpretation,
  reconcileObservationUnits,
} from "../unit-normalizer.ts";

const silentLogger = createLogger({ name: "unit-normalizer-test", level: "silent" });

describe("unit-normalizer (unit & magnitude scale reconciliation)", () => {
  describe("canonicalizeUnitString", () => {
    it("normalizes casing, unicode micro symbols, and superscripts", () => {
      expect(canonicalizeUnitString("g/dl")).toEqual({ unit: "g/dL", baseUnit: "g_dl" });
      expect(canonicalizeUnitString("u/l")).toEqual({ unit: "U/L", baseUnit: "ui_l" });
      expect(canonicalizeUnitString("Fl")).toEqual({ unit: "fL", baseUnit: "fl" });
      expect(canonicalizeUnitString("fl")).toEqual({ unit: "fL", baseUnit: "fl" });
      expect(canonicalizeUnitString("mcg/dL")).toEqual({ unit: "µg/dL", baseUnit: "ug_dl" });
      expect(canonicalizeUnitString("μg/dL")).toEqual({ unit: "µg/dL", baseUnit: "ug_dl" });
      expect(canonicalizeUnitString("uUI/mL")).toEqual({ unit: "µUI/mL", baseUnit: "uui_ml" });
      expect(canonicalizeUnitString("μUI/mL")).toEqual({ unit: "µUI/mL", baseUnit: "uui_ml" });
      expect(canonicalizeUnitString("10^6/mm³")).toEqual({
        unit: "milhões/mm³",
        baseUnit: "millions_mm3",
      });
      expect(canonicalizeUnitString("10⁶/µL")).toEqual({
        unit: "milhões/mm³",
        baseUnit: "millions_mm3",
      });
      expect(canonicalizeUnitString("10³/µL")).toEqual({
        unit: "mil/mm³",
        baseUnit: "per_mm3",
      });
      expect(canonicalizeUnitString("/mm3")).toEqual({ unit: "/mm³", baseUnit: "per_mm3" });
    });
  });

  describe("Erythrocytes / Hemácias 10^6 scale reconciliation (Issue #23)", () => {
    it("reconciles raw /mm³ value with milhões/mm³ reference range to eliminate false High flag", () => {
      const obs: LLMObservation = {
        category: "hematology",
        canonical_name: "erythrocytes",
        raw_name: "Hemácias",
        loinc_code: "789-8",
        raw_value: "5130000",
        raw_unit: "/mm³",
        normalized_value: 5130000,
        base_unit: "unknown",
        reference_low: 4.3,
        reference_high: 6.0,
      };

      const reconciled = reconcileObservationUnits(obs, silentLogger);

      expect(reconciled.normalized_value).toBe(5.13);
      expect(reconciled.raw_unit).toBe("milhões/mm³");
      expect(reconciled.base_unit).toBe("millions_mm3");
      expect(reconciled.reference_low).toBe(4.3);
      expect(reconciled.reference_high).toBe(6.0);
      expect(
        computeClinicalInterpretation(
          reconciled.normalized_value,
          reconciled.reference_low,
          reconciled.reference_high,
        ),
      ).toBe("Normal");
    });

    it("reconciles both raw value and raw bounds when both are in /mm³", () => {
      const obs: LLMObservation = {
        category: "hematology",
        canonical_name: "erythrocytes",
        raw_name: "Hemácias",
        raw_value: "5040000",
        raw_unit: "/mm³",
        normalized_value: 5040000,
        reference_low: 4300000,
        reference_high: 6000000,
      };

      const reconciled = reconcileObservationUnits(obs, silentLogger);

      expect(reconciled.normalized_value).toBe(5.04);
      expect(reconciled.reference_low).toBe(4.3);
      expect(reconciled.reference_high).toBe(6.0);
      expect(reconciled.raw_unit).toBe("milhões/mm³");
      expect(
        computeClinicalInterpretation(
          reconciled.normalized_value,
          reconciled.reference_low,
          reconciled.reference_high,
        ),
      ).toBe("Normal");
    });

    it("preserves genuine Low and High erythrocytes flags after reconciliation", () => {
      const lowObs = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "erythrocytes",
          raw_name: "Hemácias",
          raw_value: "3200000",
          raw_unit: "/mm³",
          normalized_value: 3200000,
          reference_low: 4.3,
          reference_high: 6.0,
        },
        silentLogger,
      );
      expect(lowObs.normalized_value).toBe(3.2);
      expect(
        computeClinicalInterpretation(
          lowObs.normalized_value,
          lowObs.reference_low,
          lowObs.reference_high,
        ),
      ).toBe("Low");

      const highObs = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "erythrocytes",
          raw_name: "Hemácias",
          raw_value: "6.8",
          raw_unit: "10⁶/µL",
          normalized_value: 6.8,
          reference_low: 4.3,
          reference_high: 6.0,
        },
        silentLogger,
      );
      expect(highObs.normalized_value).toBe(6.8);
      expect(highObs.raw_unit).toBe("milhões/mm³");
      expect(
        computeClinicalInterpretation(
          highObs.normalized_value,
          highObs.reference_low,
          highObs.reference_high,
        ),
      ).toBe("High");
    });
  });

  describe("Leukocytes & Platelets 10^3 scale and thousand-separator reconciliation", () => {
    it("converts mil/mm³ (10³/µL) platelets and leukocytes into canonical /mm³", () => {
      const platelets = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "platelets",
          raw_name: "Plaquetas",
          raw_value: "273",
          raw_unit: "10³/µL",
          normalized_value: 273,
          reference_low: 140,
          reference_high: 450,
        },
        silentLogger,
      );

      expect(platelets.raw_unit).toBe("/mm³");
      expect(platelets.base_unit).toBe("per_mm3");
      expect(platelets.normalized_value).toBe(273000);
      expect(platelets.reference_low).toBe(140000);
      expect(platelets.reference_high).toBe(450000);
      expect(
        computeClinicalInterpretation(
          platelets.normalized_value,
          platelets.reference_low,
          platelets.reference_high,
        ),
      ).toBe("Normal");

      const leukocytes = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "leukocytes",
          raw_name: "Leucócitos",
          raw_value: "6.48",
          raw_unit: "mil/mm³",
          normalized_value: 6.48,
          reference_low: 3.6,
          reference_high: 11.0,
        },
        silentLogger,
      );

      expect(leukocytes.raw_unit).toBe("/mm³");
      expect(leukocytes.normalized_value).toBe(6480);
      expect(leukocytes.reference_low).toBe(3600);
      expect(leukocytes.reference_high).toBe(11000);
      expect(
        computeClinicalInterpretation(
          leukocytes.normalized_value,
          leukocytes.reference_low,
          leukocytes.reference_high,
        ),
      ).toBe("Normal");
    });

    it("guards against PT-BR dot thousand-separator misparses in platelets and leukocytes bounds", () => {
      // Misparsed `140.000 a 450.000/mm³` as `140` to `450`
      const platelets = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "platelets",
          raw_name: "Plaquetas",
          raw_value: "275000",
          raw_unit: "/mm³",
          normalized_value: 275000,
          reference_low: 140,
          reference_high: 450,
        },
        silentLogger,
      );

      expect(platelets.normalized_value).toBe(275000);
      expect(platelets.reference_low).toBe(140000);
      expect(platelets.reference_high).toBe(450000);
      expect(
        computeClinicalInterpretation(
          platelets.normalized_value,
          platelets.reference_low,
          platelets.reference_high,
        ),
      ).toBe("Normal");

      // Misparsed `3.600 a 11.000/mm³` as `3.6` to `11.0`
      const leukocytes = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "leukocytes",
          raw_name: "Contagem Total dos Leucócitos",
          raw_value: "5730",
          raw_unit: "/mm³",
          normalized_value: 5730,
          reference_low: 3.6,
          reference_high: 11.0,
        },
        silentLogger,
      );

      expect(leukocytes.reference_low).toBe(3600);
      expect(leukocytes.reference_high).toBe(11000);
      expect(
        computeClinicalInterpretation(
          leukocytes.normalized_value,
          leukocytes.reference_low,
          leukocytes.reference_high,
        ),
      ).toBe("Normal");
    });
  });

  describe("Safe mass and molar clinical unit conversions", () => {
    it("converts mmol/L glucose and lipids to mg/dL with aligned reference ranges", () => {
      const glucose = reconcileObservationUnits(
        {
          category: "glucose_metabolism",
          canonical_name: "fasting_glucose",
          raw_name: "Fasting Glucose",
          raw_value: "5.0",
          raw_unit: "mmol/L",
          normalized_value: 5.0,
          reference_low: 3.9,
          reference_high: 5.5,
        },
        silentLogger,
      );

      expect(glucose.raw_unit).toBe("mg/dL");
      expect(glucose.base_unit).toBe("mg_dl");
      expect(glucose.normalized_value).toBeCloseTo(90.091, 2);
      expect(glucose.reference_low).toBeCloseTo(70.271, 2);
      expect(glucose.reference_high).toBeCloseTo(99.1, 2);
      expect(
        computeClinicalInterpretation(
          glucose.normalized_value,
          glucose.reference_low,
          glucose.reference_high,
        ),
      ).toBe("Normal");

      const cholesterol = reconcileObservationUnits(
        {
          category: "lipid_panel",
          canonical_name: "total_cholesterol",
          raw_name: "Total Cholesterol",
          raw_value: "4.5",
          raw_unit: "mmol/L",
          normalized_value: 4.5,
          reference_high: 5.17,
        },
        silentLogger,
      );

      expect(cholesterol.raw_unit).toBe("mg/dL");
      expect(cholesterol.normalized_value).toBeCloseTo(174.015, 2);
      expect(cholesterol.reference_high).toBeCloseTo(199.924, 2);
      expect(
        computeClinicalInterpretation(
          cholesterol.normalized_value,
          cholesterol.reference_low,
          cholesterol.reference_high,
        ),
      ).toBe("Normal");
    });

    it("avoids double-converting reference bounds already expressed in mg/dL", () => {
      const mixedGlucose = reconcileObservationUnits(
        {
          category: "glucose_metabolism",
          canonical_name: "fasting_glucose",
          raw_name: "Glucose",
          raw_value: "5.0",
          raw_unit: "mmol/L",
          normalized_value: 5.0,
          reference_low: 70,
          reference_high: 99,
        },
        silentLogger,
      );

      expect(mixedGlucose.normalized_value).toBeCloseTo(90.091, 2);
      expect(mixedGlucose.reference_low).toBe(70);
      expect(mixedGlucose.reference_high).toBe(99);
      expect(
        computeClinicalInterpretation(
          mixedGlucose.normalized_value,
          mixedGlucose.reference_low,
          mixedGlucose.reference_high,
        ),
      ).toBe("Normal");
    });

    it("converts µmol/L creatinine, g/L hemoglobin, and mmol/L sodium cleanly", () => {
      const creatinine = reconcileObservationUnits(
        {
          category: "renal_function",
          canonical_name: "creatinine",
          raw_name: "Creatinine",
          raw_value: "82",
          raw_unit: "µmol/L",
          normalized_value: 82,
          reference_low: 62,
          reference_high: 106,
        },
        silentLogger,
      );
      expect(creatinine.raw_unit).toBe("mg/dL");
      expect(creatinine.normalized_value).toBeCloseTo(0.927, 2);
      expect(
        computeClinicalInterpretation(
          creatinine.normalized_value,
          creatinine.reference_low,
          creatinine.reference_high,
        ),
      ).toBe("Normal");

      const hemoglobin = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "hemoglobin",
          raw_name: "Hemoglobin",
          raw_value: "154",
          raw_unit: "g/L",
          normalized_value: 154,
          reference_low: 135,
          reference_high: 178,
        },
        silentLogger,
      );
      expect(hemoglobin.raw_unit).toBe("g/dL");
      expect(hemoglobin.normalized_value).toBe(15.4);
      expect(hemoglobin.reference_low).toBe(13.5);
      expect(hemoglobin.reference_high).toBe(17.8);

      const sodium = reconcileObservationUnits(
        {
          category: "renal_function",
          canonical_name: "sodium",
          raw_name: "Sodium",
          raw_value: "139",
          raw_unit: "mmol/L",
          normalized_value: 139,
          reference_low: 136,
          reference_high: 145,
        },
        silentLogger,
      );
      expect(sodium.raw_unit).toBe("mEq/L");
      expect(sodium.base_unit).toBe("meq_l");
      expect(sodium.normalized_value).toBe(139);
    });

    it("does not corrupt albumin when a legacy lab prints a typo mg/dL unit on a 4.0 g/dL value", () => {
      const albuminTypo = reconcileObservationUnits(
        {
          category: "renal_function",
          canonical_name: "albumin",
          raw_name: "Albumina",
          raw_value: "4.0",
          raw_unit: "mg/dL",
          normalized_value: 4.0,
          reference_low: 3.5,
          reference_high: 5.2,
        },
        silentLogger,
      );

      expect(albuminTypo.raw_unit).toBe("g/dL");
      expect(albuminTypo.normalized_value).toBe(4.0);
      expect(albuminTypo.reference_low).toBe(3.5);
      expect(albuminTypo.reference_high).toBe(5.2);
      expect(
        computeClinicalInterpretation(
          albuminTypo.normalized_value,
          albuminTypo.reference_low,
          albuminTypo.reference_high,
        ),
      ).toBe("Normal");
    });
  });

  describe("Safety guards", () => {
    it("strips impossible >100 reference bounds from percentage observations", () => {
      const obs = reconcileObservationUnits(
        {
          category: "hematology",
          canonical_name: "eosinophils_percent",
          raw_name: "Eosinófilos (%)",
          raw_value: "1.9",
          raw_unit: "%",
          normalized_value: 1.9,
          base_unit: "percent",
          reference_low: 20,
          reference_high: 500,
        },
        silentLogger,
      );

      expect(obs.reference_low).toBeUndefined();
      expect(obs.reference_high).toBeUndefined();
    });

    it("swaps inverted reference bounds when reference_low > reference_high", () => {
      const obs = reconcileObservationUnits(
        {
          category: "renal_function",
          canonical_name: "potassium",
          raw_name: "Potássio",
          raw_value: "4.4",
          raw_unit: "mEq/L",
          normalized_value: 4.4,
          reference_low: 5.1,
          reference_high: 3.5,
        },
        silentLogger,
      );

      expect(obs.reference_low).toBe(3.5);
      expect(obs.reference_high).toBe(5.1);
      expect(
        computeClinicalInterpretation(obs.normalized_value, obs.reference_low, obs.reference_high),
      ).toBe("Normal");
    });
  });
});
