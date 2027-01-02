import type { TrendPoint, TrendSeries } from "@health-vitals/contracts";
import type { BadgeTone } from "@/components/ui";

export type HealthProfileId = "lipid" | "metabolic" | "renal" | "hepatic" | "hematology" | "other";

export const HEALTH_PROFILE_ORDER: readonly HealthProfileId[] = [
  "lipid",
  "metabolic",
  "renal",
  "hepatic",
  "hematology",
  "other",
];

export type ClinicalStatus = "normal" | "low" | "high" | "unknown";

export type BiomarkerSeriesInput = TrendSeries;

export interface ClassifiedBiomarker {
  series: BiomarkerSeriesInput;
  profileId: HealthProfileId;
  latestPoint: TrendPoint | null;
  refLow: number | null;
  refHigh: number | null;
  status: ClinicalStatus;
}

export interface ProfileStatusCounts {
  total: number;
  normal: number;
  low: number;
  high: number;
  unknown: number;
}

export type ProfileOverallStatus = "normal" | "attention" | "unknown";

export interface HealthProfileGroup {
  id: HealthProfileId;
  biomarkers: ClassifiedBiomarker[];
  counts: ProfileStatusCounts;
  overallStatus: ProfileOverallStatus;
}

const LOINC_TO_PROFILE: Readonly<Record<string, HealthProfileId>> = {
  // Lipid panel
  "2093-3": "lipid", // Total cholesterol
  "2085-9": "lipid", // HDL cholesterol
  "2089-1": "lipid", // LDL cholesterol
  "13457-7": "lipid", // LDL cholesterol (calculated)
  "18262-6": "lipid", // LDL cholesterol (direct)
  "2571-8": "lipid", // Triglycerides
  "13458-5": "lipid", // VLDL cholesterol
  "2091-7": "lipid", // VLDL cholesterol (direct)
  "43396-1": "lipid", // Non-HDL cholesterol
  "1869-7": "lipid", // Apolipoprotein A1
  "1884-6": "lipid", // Apolipoprotein B

  // Metabolic / glucose metabolism
  "1558-6": "metabolic", // Fasting glucose
  "2345-7": "metabolic", // Glucose (serum/plasma)
  "2339-0": "metabolic", // Glucose (blood)
  "4548-4": "metabolic", // HbA1c
  "17856-6": "metabolic", // HbA1c (IFCC/NGSP)
  "27353-2": "metabolic", // Estimated average glucose
  "20448-7": "metabolic", // Insulin

  // Renal function & electrolytes
  "2160-0": "renal", // Creatinine
  "3094-0": "renal", // Urea / BUN
  "3097-3": "renal", // BUN/Creatinine ratio
  "3084-1": "renal", // Uric acid
  "62238-1": "renal", // eGFR (CKD-EPI)
  "98979-8": "renal", // eGFR (CKD-EPI 2021)
  "33914-3": "renal", // eGFR (MDRD)
  "1751-7": "renal", // Albumin
  "2951-2": "renal", // Sodium
  "2823-3": "renal", // Potassium

  // Hepatic / liver function
  "1920-8": "hepatic", // AST / TGO
  "1742-6": "hepatic", // ALT / TGP
  "2324-2": "hepatic", // GGT
  "1975-2": "hepatic", // Total bilirubin
  "1968-7": "hepatic", // Direct bilirubin
  "1971-1": "hepatic", // Indirect bilirubin
  "6768-6": "hepatic", // Alkaline phosphatase

  // Hematology
  "718-7": "hematology", // Hemoglobin
  "4544-3": "hematology", // Hematocrit
  "789-8": "hematology", // Erythrocytes / RBC
  "787-2": "hematology", // MCV / VCM
  "785-6": "hematology", // MCH / HCM
  "786-4": "hematology", // MCHC / CHCM
  "788-0": "hematology", // RDW
  "32623-1": "hematology", // MPV
  "6690-2": "hematology", // Leukocytes / WBC
  "751-8": "hematology", // Neutrophils
  "770-8": "hematology", // Neutrophils %
  "731-0": "hematology", // Lymphocytes
  "736-9": "hematology", // Lymphocytes %
  "711-2": "hematology", // Eosinophils
  "713-8": "hematology", // Eosinophils %
  "704-7": "hematology", // Basophils
  "706-2": "hematology", // Basophils %
  "742-7": "hematology", // Monocytes
  "5905-5": "hematology", // Monocytes %
  "26508-2": "hematology", // Band neutrophils %
  "769-0": "hematology", // Segmented neutrophils %
  "777-3": "hematology", // Platelets
  "2276-4": "hematology", // Ferritin
  "2498-4": "hematology", // Serum iron
  "4537-7": "hematology", // ESR / VHS
};

const EXACT_NAME_TO_PROFILE: Readonly<Record<string, HealthProfileId>> = {
  // Lipid
  total_cholesterol: "lipid",
  cholesterol_total: "lipid",
  colesterol_total: "lipid",
  colesterol: "lipid",
  hdl: "lipid",
  hdl_c: "lipid",
  hdl_d: "lipid",
  hdl_cholesterol: "lipid",
  colesterol_hdl: "lipid",
  hdl_colesterol: "lipid",
  ldl: "lipid",
  ldl_c: "lipid",
  ldl_cholesterol: "lipid",
  colesterol_ldl: "lipid",
  ldl_colesterol: "lipid",
  vldl: "lipid",
  vldl_cholesterol: "lipid",
  colesterol_vldl: "lipid",
  vldl_colesterol: "lipid",
  non_hdl_cholesterol: "lipid",
  colesterol_nao_hdl: "lipid",
  nao_hdl_colesterol: "lipid",
  nao_hdl: "lipid",
  non_hdl: "lipid",
  triglycerides: "lipid",
  triglicerideos: "lipid",
  triglicerides: "lipid",
  apolipoprotein_a1: "lipid",
  apolipoproteina_a_1: "lipid",
  apolipoprotein_b: "lipid",
  apolipoproteina_b: "lipid",

  // Metabolic
  fasting_glucose: "metabolic",
  glucose: "metabolic",
  glicose: "metabolic",
  glicemia: "metabolic",
  glicose_jejum: "metabolic",
  glicose_em_jejum: "metabolic",
  glicemia_jejum: "metabolic",
  glicemia_em_jejum: "metabolic",
  hba1c: "metabolic",
  a1c: "metabolic",
  hemoglobin_a1c: "metabolic",
  hemoglobina_glicada: "metabolic",
  hemoglobina_glicada_a1c: "metabolic",
  insulin: "metabolic",
  insulina: "metabolic",
  homa_ir: "metabolic",
  indice_homa_ir: "metabolic",
  estimated_average_glucose: "metabolic",
  glicemia_media_estimada: "metabolic",
  egm: "metabolic",

  // Renal
  creatinine: "renal",
  creatinina: "renal",
  urea: "renal",
  ureia: "renal",
  bun: "renal",
  blood_urea_nitrogen: "renal",
  nitrogenio_ureico: "renal",
  uric_acid: "renal",
  acido_urico: "renal",
  egfr: "renal",
  estimated_gfr: "renal",
  etfg: "renal",
  taxa_de_filtracao_glomerular: "renal",
  taxa_filtracao_glomerular: "renal",
  albumin: "renal",
  albumina: "renal",
  sodium: "renal",
  sodio: "renal",
  potassium: "renal",
  potassio: "renal",

  // Hepatic
  ast: "hepatic",
  tgo: "hepatic",
  ast_tgo: "hepatic",
  tgo_ast: "hepatic",
  aspartato_aminotransferase: "hepatic",
  aspartate_aminotransferase: "hepatic",
  transaminase_oxalacetica: "hepatic",
  alt: "hepatic",
  tgp: "hepatic",
  alt_tgp: "hepatic",
  tgp_alt: "hepatic",
  alanina_aminotransferase: "hepatic",
  alanine_aminotransferase: "hepatic",
  transaminase_piruvica: "hepatic",
  ggt: "hepatic",
  gama_gt: "hepatic",
  gamma_gt: "hepatic",
  gama_glutamil_transferase: "hepatic",
  gamma_glutamyl_transferase: "hepatic",
  bilirubin: "hepatic",
  bilirrubina: "hepatic",
  total_bilirubin: "hepatic",
  bilirrubina_total: "hepatic",
  direct_bilirubin: "hepatic",
  bilirrubina_direta: "hepatic",
  indirect_bilirubin: "hepatic",
  bilirrubina_indireta: "hepatic",
  alkaline_phosphatase: "hepatic",
  alp: "hepatic",
  fosfatase_alcalina: "hepatic",

  // Hematology
  hemoglobin: "hematology",
  hemoglobina: "hematology",
  hematocrit: "hematology",
  hematocrito: "hematology",
  erythrocytes: "hematology",
  rbc: "hematology",
  red_blood_cells: "hematology",
  hemacias: "hematology",
  eritrocitos: "hematology",
  mcv: "hematology",
  vcm: "hematology",
  mch: "hematology",
  hcm: "hematology",
  mchc: "hematology",
  chcm: "hematology",
  rdw: "hematology",
  mpv: "hematology",
  leukocytes: "hematology",
  wbc: "hematology",
  white_blood_cells: "hematology",
  leucocitos: "hematology",
  leucocitos_totais: "hematology",
  neutrophils: "hematology",
  neutrophils_percent: "hematology",
  neutrofilos: "hematology",
  lymphocytes: "hematology",
  lymphocytes_percent: "hematology",
  linfocitos: "hematology",
  eosinophils: "hematology",
  eosinophils_percent: "hematology",
  eosinofilos: "hematology",
  basophils: "hematology",
  basophils_percent: "hematology",
  basofilos: "hematology",
  monocytes: "hematology",
  monocytes_percent: "hematology",
  monocitos: "hematology",
  band_neutrophils: "hematology",
  band_neutrophils_percent: "hematology",
  segmented_neutrophils: "hematology",
  segmented_neutrophils_percent: "hematology",
  platelets: "hematology",
  plaquetas: "hematology",
  plaquetas_totais: "hematology",
  ferritin: "hematology",
  ferritina: "hematology",
  serum_iron: "hematology",
  iron: "hematology",
  ferro: "hematology",
  ferro_serico: "hematology",
  esr: "hematology",
  vhs: "hematology",
  hemossedimentacao: "hematology",
};

interface KeywordRule {
  profile: HealthProfileId;
  pattern: RegExp;
}

// Ordered so specific metabolic rules (e.g. HbA1c / "hemoglobina glicada")
// match before broader hematology terms ("hemoglobina").
const PROFILE_KEYWORD_RULES: readonly KeywordRule[] = [
  {
    profile: "metabolic",
    pattern:
      /(?:^|_)(hba1c|a1c|hemoglobin_a1c|hemoglobina_glicada|glicose|glucose|glicemia|insulin|insulina|homa_ir|homa)(?:_|$)/,
  },
  {
    profile: "lipid",
    pattern:
      /(?:^|_)(cholesterol|colesterol|hdl|ldl|vldl|triglyceride|triglycerides|triglicerideo|triglicerideos|trigliceride|triglicerides|apolipoprotein|apolipoproteina)(?:_|$)/,
  },
  {
    profile: "renal",
    pattern:
      /(?:^|_)(creatinine|creatinina|urea|ureia|bun|uric_acid|acido_urico|egfr|etfg|gfr|filtracao_glomerular|glomerular_filtration|albumin|albumina|sodium|sodio|potassium|potassio)(?:_|$)/,
  },
  {
    profile: "hepatic",
    pattern:
      /(?:^|_)(ast|tgo|alt|tgp|ggt|gama_gt|gamma_gt|bilirubin|bilirrubina|alkaline_phosphatase|fosfatase_alcalina|aspartate_aminotransferase|aspartato_aminotransferase|alanine_aminotransferase|alanina_aminotransferase|transaminase)(?:_|$)/,
  },
  {
    profile: "hematology",
    pattern:
      /(?:^|_)(hemoglobin|hemoglobina|hematocrit|hematocrito|erythrocyte|erythrocytes|eritrocito|eritrocitos|hemacia|hemacias|rbc|red_blood_cell|red_blood_cells|leukocyte|leukocytes|leucocito|leucocitos|wbc|white_blood_cell|white_blood_cells|platelet|platelets|plaqueta|plaquetas|neutrophil|neutrophils|neutrofilo|neutrofilos|lymphocyte|lymphocytes|linfocito|linfocitos|eosinophil|eosinophils|eosinofilo|eosinofilos|basophil|basophils|basofilo|basofilos|monocyte|monocytes|monocito|monocitos|ferritin|ferritina|mcv|vcm|mch|hcm|mchc|chcm|rdw|mpv)(?:_|$)/,
  },
];

const CANONICAL_NAME_ALIASES: Readonly<Record<string, string>> = {
  total_cholesterol: "total_cholesterol",
  cholesterol_total: "total_cholesterol",
  colesterol_total: "total_cholesterol",
  ldl_cholesterol: "ldl_cholesterol",
  colesterol_ldl: "ldl_cholesterol",
  ldl: "ldl_cholesterol",
  hdl_cholesterol: "hdl_cholesterol",
  colesterol_hdl: "hdl_cholesterol",
  hdl: "hdl_cholesterol",
  non_hdl_cholesterol: "non_hdl_cholesterol",
  colesterol_nao_hdl: "non_hdl_cholesterol",
  triglycerides: "triglycerides",
  triglicerideos: "triglycerides",
  fasting_glucose: "fasting_glucose",
  glicemia_em_jejum: "fasting_glucose",
  glicemia_jejum: "fasting_glucose",
  glicose_em_jejum: "fasting_glucose",
  glicose_jejum: "fasting_glucose",
  hba1c: "hba1c",
  hemoglobina_glicada: "hba1c",
  hemoglobina_glicada_hba1c: "hba1c",
  insulin: "insulin",
  insulina: "insulin",
  estimated_average_glucose: "estimated_average_glucose",
  glicemia_media_estimada: "estimated_average_glucose",
  creatinine: "creatinine",
  creatinina: "creatinine",
  estimated_gfr: "estimated_gfr",
  egfr: "estimated_gfr",
  tfg_estimada: "estimated_gfr",
  urea: "urea",
  ureia: "urea",
  uric_acid: "uric_acid",
  acido_urico: "uric_acid",
  albumin: "albumin",
  albumina: "albumin",
  ast: "ast",
  tgo: "ast",
  ast_sgot: "ast",
  tgo_ast: "ast",
  ast_tgo: "ast",
  alt: "alt",
  tgp: "alt",
  alt_sgpt: "alt",
  tgp_alt: "alt",
  alt_tgp: "alt",
  ggt: "ggt",
  gama_gt: "ggt",
  gamma_gt: "ggt",
  total_bilirubin: "total_bilirubin",
  bilirrubina_total: "total_bilirubin",
  hemoglobin: "hemoglobin",
  hemoglobina: "hemoglobin",
  hematocrit: "hematocrit",
  hematocrito: "hematocrit",
  platelets: "platelets",
  plaquetas: "platelets",
  ferritin: "ferritin",
  ferritina: "ferritin",
};

/**
 * Strip diacritics and normalize separators to lowercase snake_case.
 */
export function normalizeBiomarkerToken(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Resolve a raw or localized biomarker name into a known canonical biomarker key.
 */
export function resolveCanonicalBiomarkerName(input: string): string | null {
  const token = normalizeBiomarkerToken(input);
  if (!token) {
    return null;
  }
  return CANONICAL_NAME_ALIASES[token] ?? null;
}

function matchProfileByToken(token: string): HealthProfileId | null {
  if (!token) {
    return null;
  }
  const exact = EXACT_NAME_TO_PROFILE[token];
  if (exact) {
    return exact;
  }
  for (const rule of PROFILE_KEYWORD_RULES) {
    if (rule.pattern.test(token)) {
      return rule.profile;
    }
  }
  return null;
}

const CATEGORY_TO_PROFILE: Readonly<Record<string, HealthProfileId>> = {
  lipid_panel: "lipid",
  glucose_metabolism: "metabolic",
  renal_function: "renal",
  liver_function: "hepatic",
  hematology: "hematology",
};

/**
 * Resolve a biomarker into one of the five clinical health profiles or the `other` fallback.
 * Precedence: LOINC code -> canonical_name -> raw_name -> category -> "other".
 */
export function resolveHealthProfileId(input: {
  canonical_name: string;
  loinc_code?: string | null;
  raw_name?: string | null;
  category?: string | null;
}): HealthProfileId {
  const trimmedLoinc = input.loinc_code?.trim();
  if (trimmedLoinc && trimmedLoinc in LOINC_TO_PROFILE) {
    return LOINC_TO_PROFILE[trimmedLoinc];
  }

  const canonicalMatch = matchProfileByToken(normalizeBiomarkerToken(input.canonical_name));
  if (canonicalMatch) {
    return canonicalMatch;
  }

  if (input.raw_name) {
    const rawMatch = matchProfileByToken(normalizeBiomarkerToken(input.raw_name));
    if (rawMatch) {
      return rawMatch;
    }
  }

  const trimmedCategory = input.category?.trim();
  if (trimmedCategory && trimmedCategory in CATEGORY_TO_PROFILE) {
    return CATEGORY_TO_PROFILE[trimmedCategory];
  }

  return "other";
}

function toFiniteNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Classify a biomarker measurement against optional inclusive reference bounds.
 * Returns `"unknown"` when the value is invalid or neither reference bound is present.
 */
export function classifyClinicalStatus(
  value: number | null | undefined,
  refLow: number | null | undefined,
  refHigh: number | null | undefined,
): ClinicalStatus {
  const numericValue = toFiniteNumber(value);
  const low = toFiniteNumber(refLow);
  const high = toFiniteNumber(refHigh);

  if (numericValue === null || (low === null && high === null)) {
    return "unknown";
  }
  if (low !== null && numericValue < low) {
    return "low";
  }
  if (high !== null && numericValue > high) {
    return "high";
  }
  return "normal";
}

export function getClinicalStatusTone(status: ClinicalStatus): BadgeTone {
  switch (status) {
    case "normal":
      return "success";
    case "low":
    case "high":
      return "error";
    default:
      return "neutral";
  }
}

export function getLatestPoint(points: readonly TrendPoint[]): TrendPoint | null {
  if (points.length === 0) {
    return null;
  }
  let latest = points[0];
  for (let i = 1; i < points.length; i += 1) {
    const candidate = points[i];
    if (candidate.date.localeCompare(latest.date) >= 0) {
      latest = candidate;
    }
  }
  return latest;
}

function findLatestNonNullRef(
  points: readonly TrendPoint[],
  field: "reference_low" | "reference_high",
): number | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const candidate = toFiniteNumber(points[i][field]);
    if (candidate !== null) {
      return candidate;
    }
  }
  return null;
}

export function resolveReferenceRange(
  points: readonly TrendPoint[],
  latestPoint: TrendPoint | null,
): { refLow: number | null; refHigh: number | null } {
  const refLow =
    toFiniteNumber(latestPoint?.reference_low) ?? findLatestNonNullRef(points, "reference_low");
  const refHigh =
    toFiniteNumber(latestPoint?.reference_high) ?? findLatestNonNullRef(points, "reference_high");
  return { refLow, refHigh };
}

export function classifyBiomarker(series: BiomarkerSeriesInput): ClassifiedBiomarker {
  const latestPoint = getLatestPoint(series.points);
  const { refLow, refHigh } = resolveReferenceRange(series.points, latestPoint);
  const status = classifyClinicalStatus(latestPoint?.value, refLow, refHigh);

  return {
    series,
    profileId: resolveHealthProfileId(series),
    latestPoint,
    refLow,
    refHigh,
    status,
  };
}

function computeStatusCounts(biomarkers: readonly ClassifiedBiomarker[]): ProfileStatusCounts {
  const counts: ProfileStatusCounts = {
    total: biomarkers.length,
    normal: 0,
    low: 0,
    high: 0,
    unknown: 0,
  };

  for (const biomarker of biomarkers) {
    counts[biomarker.status] += 1;
  }

  return counts;
}

function resolveOverallStatus(counts: ProfileStatusCounts): ProfileOverallStatus {
  if (counts.high > 0 || counts.low > 0) {
    return "attention";
  }
  if (counts.normal > 0) {
    return "normal";
  }
  return "unknown";
}

/**
 * Group biomarker trend series into clinical health profiles in deterministic order.
 * Metrics that do not match the 5 core panels are preserved in the `other` group.
 */
export function groupBiomarkersByProfile(
  seriesList: readonly BiomarkerSeriesInput[],
): HealthProfileGroup[] {
  const buckets = new Map<HealthProfileId, ClassifiedBiomarker[]>();

  for (const series of seriesList) {
    const classified = classifyBiomarker(series);
    const existing = buckets.get(classified.profileId);
    if (existing) {
      existing.push(classified);
    } else {
      buckets.set(classified.profileId, [classified]);
    }
  }

  const groups: HealthProfileGroup[] = [];
  for (const profileId of HEALTH_PROFILE_ORDER) {
    const biomarkers = buckets.get(profileId);
    if (!biomarkers || biomarkers.length === 0) {
      continue;
    }
    const counts = computeStatusCounts(biomarkers);
    groups.push({
      id: profileId,
      biomarkers,
      counts,
      overallStatus: resolveOverallStatus(counts),
    });
  }

  return groups;
}
