import type {
  ClinicalInterpretation,
  LLMObservation,
  ObservationBaseUnit,
} from "@health-vitals/contracts";
import type { Logger } from "../logger/interface.ts";

export interface CanonicalUnitMatch {
  unit: string;
  baseUnit: ObservationBaseUnit;
}

interface UnitConversionRule {
  fromUnit: string;
  toUnit: string;
  toBaseUnit: ObservationBaseUnit;
  factor: number;
  /** Minimum raw value required before applying conversion (guards against lab unit typos) */
  minRawValue?: number;
}

const LEUKOCYTE_ABSOLUTE_ANALYTES = new Set([
  "leukocytes",
  "neutrophils",
  "lymphocytes",
  "eosinophils",
  "basophils",
  "monocytes",
  "band_neutrophils",
  "segmented_neutrophils",
]);

/**
 * Leukocyte analytes whose typical `/mm³` values are >= 500 while `10³`-scaled values are <= 50.
 * Used for deterministic detection of PT-BR `.` thousand-separator misparses (e.g. `3.600` -> `3.6`).
 */
const HIGH_COUNT_LEUKOCYTE_ANALYTES = new Set(["leukocytes", "neutrophils", "lymphocytes"]);

const MG_DL_ANALYTES = new Set([
  "fasting_glucose",
  "estimated_average_glucose",
  "total_cholesterol",
  "hdl_cholesterol",
  "ldl_cholesterol",
  "vldl_cholesterol",
  "non_hdl_cholesterol",
  "triglycerides",
  "creatinine",
  "urea",
  "uric_acid",
  "calcium",
  "magnesium",
]);

const G_DL_ANALYTES = new Set(["hemoglobin", "albumin", "total_protein", "mchc"]);

const CLINICAL_UNIT_CONVERSIONS: Readonly<Record<string, readonly UnitConversionRule[]>> = {
  // Glucose metabolism
  fasting_glucose: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 18.0182 },
    { fromUnit: "g/dL", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1000 },
    { fromUnit: "mg/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 0.1 },
  ],
  estimated_average_glucose: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 18.0182 },
  ],

  // Lipid panel
  total_cholesterol: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 38.67 },
    { fromUnit: "g/dL", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1000 },
    { fromUnit: "mg/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 0.1 },
  ],
  hdl_cholesterol: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 38.67 },
    { fromUnit: "g/dL", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1000 },
    { fromUnit: "mg/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 0.1 },
  ],
  ldl_cholesterol: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 38.67 },
    { fromUnit: "g/dL", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1000 },
    { fromUnit: "mg/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 0.1 },
  ],
  vldl_cholesterol: [{ fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 38.67 }],
  non_hdl_cholesterol: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 38.67 },
  ],
  triglycerides: [
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 88.57 },
    { fromUnit: "g/dL", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1000 },
    { fromUnit: "mg/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 0.1 },
  ],

  // Renal & electrolytes
  creatinine: [
    { fromUnit: "µmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1 / 88.42 },
    { fromUnit: "mg/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 0.1 },
  ],
  urea: [{ fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 6.006 }],
  uric_acid: [
    { fromUnit: "µmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 1 / 59.48 },
    { fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 16.81 },
  ],
  sodium: [{ fromUnit: "mmol/L", toUnit: "mEq/L", toBaseUnit: "meq_l", factor: 1 }],
  potassium: [{ fromUnit: "mmol/L", toUnit: "mEq/L", toBaseUnit: "meq_l", factor: 1 }],

  // Minerals & iron
  calcium: [{ fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 4.008 }],
  magnesium: [{ fromUnit: "mmol/L", toUnit: "mg/dL", toBaseUnit: "mg_dl", factor: 2.431 }],
  serum_iron: [{ fromUnit: "µmol/L", toUnit: "µg/dL", toBaseUnit: "ug_dl", factor: 5.585 }],

  // Proteins & hemoglobin (g/dL canonical; minRawValue=100 prevents corrupting lab-typo refs like 4.0)
  hemoglobin: [
    { fromUnit: "g/L", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.1 },
    { fromUnit: "mg/dL", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.001, minRawValue: 100 },
  ],
  albumin: [
    { fromUnit: "g/L", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.1 },
    { fromUnit: "mg/dL", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.001, minRawValue: 100 },
  ],
  total_protein: [
    { fromUnit: "g/L", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.1 },
    { fromUnit: "mg/dL", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.001, minRawValue: 100 },
  ],
  mchc: [{ fromUnit: "g/L", toUnit: "g/dL", toBaseUnit: "g_dl", factor: 0.1 }],
};

/**
 * Round a floating-point clinical value cleanly to avoid IEEE-754 artifacts (e.g. 5.130000000000001).
 */
export function roundClinicalValue(value: number, maxDecimals = 3): number {
  const factor = 10 ** maxDecimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Compute clinical interpretation (`Low` / `High` / `Normal`) using the exact semantics
 * used by the API report observations service.
 */
export function computeClinicalInterpretation(
  value: number | null | undefined,
  referenceLow: number | null | undefined,
  referenceHigh: number | null | undefined,
): ClinicalInterpretation {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Normal";
  }
  if (referenceLow !== null && referenceLow !== undefined && value < referenceLow) {
    return "Low";
  }
  if (referenceHigh !== null && referenceHigh !== undefined && value > referenceHigh) {
    return "High";
  }
  return "Normal";
}

const UNIT_PATTERNS: ReadonlyArray<{ pattern: RegExp; match: CanonicalUnitMatch }> = [
  {
    pattern:
      /^(?:milh[oõ]es\/mm[³3]|(?:x\s*)?10(?:\^6|[⁶6])\/(?:mm[³3]|[µu]l)|m\/[µu]l|millions?\/mm[³3])$/i,
    match: { unit: "milhões/mm³", baseUnit: "millions_mm3" },
  },
  {
    pattern:
      /^(?:mil\/mm[³3]|(?:x\s*)?10(?:\^3|[³3])\/(?:mm[³3]|[µu]l)|k\/[µu]l|thousands?\/mm[³3])$/i,
    match: { unit: "mil/mm³", baseUnit: "per_mm3" },
  },
  {
    pattern: /^(?:(?:c[eé]l(?:ula)?s?)?\/mm[³3]|\/[µu]l)$/i,
    match: { unit: "/mm³", baseUnit: "per_mm3" },
  },
  { pattern: /^%$/, match: { unit: "%", baseUnit: "percent" } },
  { pattern: /^mg\/dl$/i, match: { unit: "mg/dL", baseUnit: "mg_dl" } },
  { pattern: /^g\/dl$/i, match: { unit: "g/dL", baseUnit: "g_dl" } },
  { pattern: /^g\/l$/i, match: { unit: "g/L", baseUnit: "g_dl" } },
  { pattern: /^mg\/l$/i, match: { unit: "mg/L", baseUnit: "mg_l" } },
  { pattern: /^(?:[µu]g|mcg)\/dl$/i, match: { unit: "µg/dL", baseUnit: "ug_dl" } },
  { pattern: /^(?:ng\/ml|[µu]g\/l|mcg\/l)$/i, match: { unit: "ng/mL", baseUnit: "ng_ml" } },
  { pattern: /^ng\/dl$/i, match: { unit: "ng/dL", baseUnit: "ng_dl" } },
  { pattern: /^pg\/ml$/i, match: { unit: "pg/mL", baseUnit: "pg_ml" } },
  { pattern: /^mmol\/l$/i, match: { unit: "mmol/L", baseUnit: "mmol_l" } },
  { pattern: /^[µu]mol\/l$/i, match: { unit: "µmol/L", baseUnit: "mmol_l" } },
  { pattern: /^meq\/l$/i, match: { unit: "mEq/L", baseUnit: "meq_l" } },
  { pattern: /^(?:u|ui|iu)\/l$/i, match: { unit: "U/L", baseUnit: "ui_l" } },
  { pattern: /^(?:[µu]ui|m?ui|miu)\/(?:ml|l)$/i, match: { unit: "µUI/mL", baseUnit: "uui_ml" } },
  { pattern: /^fl$/i, match: { unit: "fL", baseUnit: "fl" } },
  { pattern: /^pg$/i, match: { unit: "pg", baseUnit: "pg" } },
  { pattern: /^ml\/min(?:\/1\.73m[²2])?$/i, match: { unit: "mL/min/1.73m²", baseUnit: "ml_min" } },
  { pattern: /^mm\/h$/i, match: { unit: "mm/h", baseUnit: "mm_h" } },
];

/**
 * Canonicalize unit formatting/casing/unicode variants into a clean display unit and DB base_unit.
 */
export function canonicalizeUnitString(rawUnit?: string): CanonicalUnitMatch | undefined {
  if (!rawUnit) {
    return undefined;
  }

  const cleaned = rawUnit
    .trim()
    .replace(/\u03BC/g, "µ") // Greek mu -> micro sign
    .replace(/\s+/g, " ");

  if (!cleaned) {
    return undefined;
  }

  const compact = cleaned.replace(/\s*\/\s*/g, "/");

  for (const { pattern, match } of UNIT_PATTERNS) {
    if (pattern.test(compact)) {
      return match;
    }
  }

  return undefined;
}

function isPercentageObservation(obs: LLMObservation): boolean {
  return (
    obs.base_unit === "percent" ||
    obs.raw_unit?.trim() === "%" ||
    obs.canonical_name.endsWith("_percent")
  );
}

function scaleOptional(
  value: number | undefined,
  predicate: (n: number) => boolean,
  factor: number,
): { value: number | undefined; changed: boolean } {
  if (value !== undefined && predicate(value)) {
    return { value: roundClinicalValue(value * factor), changed: true };
  }
  return { value, changed: false };
}

function applyScaledResult(
  obs: LLMObservation,
  unit: string,
  baseUnit: ObservationBaseUnit,
  value: number | undefined,
  low: number | undefined,
  high: number | undefined,
): LLMObservation {
  return {
    ...obs,
    raw_unit: unit,
    base_unit: baseUnit,
    ...(value !== undefined ? { normalized_value: value } : {}),
    ...(low !== undefined ? { reference_low: low } : {}),
    ...(high !== undefined ? { reference_high: high } : {}),
  };
}

function reconcileErythrocytes(obs: LLMObservation, logger?: Logger): LLMObservation {
  const isRawPerMm3 = obs.raw_unit === "/mm³";
  const valueScale = scaleOptional(
    obs.normalized_value,
    (n) => n >= 100_000 || (isRawPerMm3 && n >= 1_000),
    1e-6,
  );
  const lowScale = scaleOptional(obs.reference_low, (n) => n >= 100_000, 1e-6);
  const highScale = scaleOptional(obs.reference_high, (n) => n >= 100_000, 1e-6);
  const reconciled = valueScale.changed || lowScale.changed || highScale.changed;

  if (!reconciled && !isRawPerMm3 && obs.raw_unit !== "milhões/mm³") {
    return obs;
  }

  if (reconciled) {
    logger?.info("Reconciled erythrocytes 10^6 scale into milhões/mm³", {
      canonical_name: obs.canonical_name,
      original_value: obs.normalized_value,
      reconciled_value: valueScale.value,
      reference_low: lowScale.value,
      reference_high: highScale.value,
    });
  }

  return applyScaledResult(
    obs,
    "milhões/mm³",
    "millions_mm3",
    valueScale.value,
    lowScale.value,
    highScale.value,
  );
}

function scaleThousandsToPerMm3(
  obs: LLMObservation,
  threshold: number,
): {
  value: number | undefined;
  low: number | undefined;
  high: number | undefined;
  changed: boolean;
} {
  const v = scaleOptional(obs.normalized_value, (n) => n < threshold, 1_000);
  const l = scaleOptional(obs.reference_low, (n) => n > 0 && n < threshold, 1_000);
  const h = scaleOptional(obs.reference_high, (n) => n > 0 && n < threshold, 1_000);
  return {
    value: v.value,
    low: l.value,
    high: h.value,
    changed: v.changed || l.changed || h.changed,
  };
}

function reconcilePlateletsPerMm3Guards(obs: LLMObservation): {
  value: number | undefined;
  low: number | undefined;
  high: number | undefined;
  changed: boolean;
} {
  const valueInPerMm3 = obs.normalized_value !== undefined && obs.normalized_value >= 10_000;
  if (valueInPerMm3) {
    const l = scaleOptional(obs.reference_low, (n) => n > 0 && n < 10_000, 1_000);
    const h = scaleOptional(obs.reference_high, (n) => n > 0 && n < 10_000, 1_000);
    return {
      value: obs.normalized_value,
      low: l.value,
      high: h.value,
      changed: l.changed || h.changed,
    };
  }

  const boundsInPerMm3 =
    (obs.reference_low !== undefined && obs.reference_low >= 10_000) ||
    (obs.reference_high !== undefined && obs.reference_high >= 10_000);

  if (boundsInPerMm3) {
    const v = scaleOptional(obs.normalized_value, (n) => n > 0 && n < 2_000, 1_000);
    return {
      value: v.value,
      low: obs.reference_low,
      high: obs.reference_high,
      changed: v.changed,
    };
  }

  return {
    value: obs.normalized_value,
    low: obs.reference_low,
    high: obs.reference_high,
    changed: false,
  };
}

function reconcilePlatelets(obs: LLMObservation, logger?: Logger): LLMObservation {
  const isThousandsUnit = obs.raw_unit === "mil/mm³";
  const scaled = isThousandsUnit
    ? scaleThousandsToPerMm3(obs, 10_000)
    : reconcilePlateletsPerMm3Guards(obs);

  if (!scaled.changed && !isThousandsUnit) {
    return obs;
  }

  logger?.info("Reconciled platelets 10^3 scale into /mm³", {
    canonical_name: obs.canonical_name,
    original_value: obs.normalized_value,
    reconciled_value: scaled.value,
    reference_low: scaled.low,
    reference_high: scaled.high,
  });

  return applyScaledResult(obs, "/mm³", "per_mm3", scaled.value, scaled.low, scaled.high);
}

function reconcileLeukocytePerMm3Guards(obs: LLMObservation): {
  value: number | undefined;
  low: number | undefined;
  high: number | undefined;
  changed: boolean;
} {
  if (!HIGH_COUNT_LEUKOCYTE_ANALYTES.has(obs.canonical_name)) {
    return {
      value: obs.normalized_value,
      low: obs.reference_low,
      high: obs.reference_high,
      changed: false,
    };
  }

  const val = obs.normalized_value;
  const low = obs.reference_low;
  const high = obs.reference_high;

  if (val !== undefined && val >= 500 && high !== undefined && high > 0 && high <= 50) {
    const l = scaleOptional(low, (n) => n > 0 && n <= 50, 1_000);
    return {
      value: val,
      low: l.value,
      high: roundClinicalValue(high * 1_000),
      changed: true,
    };
  }

  const boundsInPerMm3 = (low !== undefined && low >= 500) || (high !== undefined && high >= 500);
  if (val !== undefined && val > 0 && val <= 50 && boundsInPerMm3) {
    return {
      value: roundClinicalValue(val * 1_000),
      low,
      high,
      changed: true,
    };
  }

  return { value: val, low, high, changed: false };
}

function reconcileLeukocyteSeries(obs: LLMObservation, logger?: Logger): LLMObservation {
  const isThousandsUnit = obs.raw_unit === "mil/mm³";
  const scaled = isThousandsUnit
    ? scaleThousandsToPerMm3(obs, 200)
    : reconcileLeukocytePerMm3Guards(obs);

  if (!scaled.changed && !isThousandsUnit) {
    return obs;
  }

  logger?.info("Reconciled leukocyte 10^3 scale into /mm³", {
    canonical_name: obs.canonical_name,
    original_value: obs.normalized_value,
    reconciled_value: scaled.value,
    reference_low: scaled.low,
    reference_high: scaled.high,
  });

  return applyScaledResult(obs, "/mm³", "per_mm3", scaled.value, scaled.low, scaled.high);
}

/**
 * Determine whether a reference bound belongs to the original source unit scale
 * (and should be converted by `factor`) rather than already being in the target unit scale.
 */
function shouldConvertBound(
  bound: number,
  originalValue: number | undefined,
  convertedValue: number | undefined,
): boolean {
  if (bound <= 0) {
    return true;
  }
  if (
    originalValue === undefined ||
    originalValue <= 0 ||
    convertedValue === undefined ||
    convertedValue <= 0
  ) {
    return true;
  }
  const distToOriginal = Math.abs(Math.log10(bound / originalValue));
  const distToConverted = Math.abs(Math.log10(bound / convertedValue));
  return distToOriginal <= distToConverted;
}

function convertOptionalBound(
  bound: number | undefined,
  factor: number,
  originalValue: number | undefined,
  convertedValue: number | undefined,
): number | undefined {
  if (bound === undefined) {
    return undefined;
  }
  return shouldConvertBound(bound, originalValue, convertedValue)
    ? roundClinicalValue(bound * factor)
    : bound;
}

function reconcileClinicalUnitConversion(obs: LLMObservation, logger?: Logger): LLMObservation {
  const rules = CLINICAL_UNIT_CONVERSIONS[obs.canonical_name];
  const rule = rules && obs.raw_unit ? rules.find((c) => c.fromUnit === obs.raw_unit) : undefined;
  if (!rule) {
    return obs;
  }

  const originalValue = obs.normalized_value;
  if (
    rule.minRawValue !== undefined &&
    originalValue !== undefined &&
    originalValue < rule.minRawValue
  ) {
    // Guard against lab unit typos (e.g. Albumina `4.0 g/dL` mislabeled `mg/dL`)
    return { ...obs, raw_unit: rule.toUnit, base_unit: rule.toBaseUnit };
  }

  const convertedValue =
    originalValue !== undefined ? roundClinicalValue(originalValue * rule.factor) : undefined;
  const convertedLow = convertOptionalBound(
    obs.reference_low,
    rule.factor,
    originalValue,
    convertedValue,
  );
  const convertedHigh = convertOptionalBound(
    obs.reference_high,
    rule.factor,
    originalValue,
    convertedValue,
  );

  if (rule.factor !== 1) {
    logger?.info("Converted observation to canonical clinical unit", {
      canonical_name: obs.canonical_name,
      from_unit: rule.fromUnit,
      to_unit: rule.toUnit,
      original_value: originalValue,
      converted_value: convertedValue,
    });
  }

  return applyScaledResult(
    obs,
    rule.toUnit,
    rule.toBaseUnit,
    convertedValue,
    convertedLow,
    convertedHigh,
  );
}

function stripInvalidPercentBounds(obs: LLMObservation, logger?: Logger): LLMObservation {
  if (!isPercentageObservation(obs)) {
    return obs;
  }

  const lowInvalid =
    obs.reference_low !== undefined && (obs.reference_low < 0 || obs.reference_low > 100);
  const highInvalid =
    obs.reference_high !== undefined && (obs.reference_high < 0 || obs.reference_high > 100);

  if (!lowInvalid && !highInvalid) {
    return obs;
  }

  logger?.warn("Stripping unit-mismatched reference range from percentage observation", {
    canonical_name: obs.canonical_name,
    raw_name: obs.raw_name,
    raw_unit: obs.raw_unit,
    reference_low: obs.reference_low,
    reference_high: obs.reference_high,
  });
  const { reference_low: _low, reference_high: _high, ...rest } = obs;
  return rest;
}

function normalizeBoundOrdering(obs: LLMObservation, logger?: Logger): LLMObservation {
  if (
    obs.reference_low === undefined ||
    obs.reference_high === undefined ||
    obs.reference_low <= obs.reference_high
  ) {
    return obs;
  }

  logger?.warn("Swapping inverted reference bounds", {
    canonical_name: obs.canonical_name,
    reference_low: obs.reference_low,
    reference_high: obs.reference_high,
  });
  return {
    ...obs,
    reference_low: obs.reference_high,
    reference_high: obs.reference_low,
  };
}

function resolveDefaultBaseUnit(obs: LLMObservation): LLMObservation {
  if (obs.base_unit && obs.base_unit !== "unknown") {
    return obs;
  }
  if (MG_DL_ANALYTES.has(obs.canonical_name) && obs.raw_unit === "mg/dL") {
    return { ...obs, base_unit: "mg_dl" };
  }
  if (G_DL_ANALYTES.has(obs.canonical_name) && obs.raw_unit === "g/dL") {
    return { ...obs, base_unit: "g_dl" };
  }
  return obs;
}

function applyPostReconciliationGuards(obs: LLMObservation, logger?: Logger): LLMObservation {
  const afterPercent = stripInvalidPercentBounds(obs, logger);
  const afterOrdering = normalizeBoundOrdering(afterPercent, logger);
  return resolveDefaultBaseUnit(afterOrdering);
}

/**
 * Deterministic unit & magnitude reconciliation harness.
 * Ensures `normalized_value`, `reference_low`, `reference_high`, `raw_unit`, and `base_unit`
 * share a consistent clinical unit and order of magnitude before persistence or interpretation.
 */
export function reconcileObservationUnits(obs: LLMObservation, logger?: Logger): LLMObservation {
  // Step 1: Normalize unit casing/unicode formatting
  const unitMatch = canonicalizeUnitString(obs.raw_unit);
  let current: LLMObservation = unitMatch
    ? {
        ...obs,
        raw_unit: unitMatch.unit,
        base_unit: unitMatch.baseUnit,
      }
    : { ...obs };

  // Step 2: Hematology 10^6 and 10^3 scale reconciliation
  if (!isPercentageObservation(current)) {
    if (current.canonical_name === "erythrocytes") {
      current = reconcileErythrocytes(current, logger);
    } else if (current.canonical_name === "platelets") {
      current = reconcilePlatelets(current, logger);
    } else if (LEUKOCYTE_ABSOLUTE_ANALYTES.has(current.canonical_name)) {
      current = reconcileLeukocyteSeries(current, logger);
    }
  }

  // Step 3: Safe analyte-aware mass & molar unit conversions
  current = reconcileClinicalUnitConversion(current, logger);

  // Step 4: Final safety guards (percentage bounds & bound ordering)
  return applyPostReconciliationGuards(current, logger);
}
