import { z } from "zod";

/**
 * Extraction pipeline versioning and deterministic decoding defaults.
 * Increment whenever prompt instructions or deterministic normalization rules change.
 */
export const EXTRACTION_PROMPT_VERSION = "2.0.0";
export const NORMALIZER_VERSION = "2.0.0";
export const DEFAULT_EXTRACTION_TEMPERATURE = 0;
export const DEFAULT_EXTRACTION_SEED = 42;

/**
 * Supported clinical observation categories
 */
export const OBSERVATION_CATEGORIES = [
  "lipid_panel",
  "glucose_metabolism",
  "blood_pressure",
  "hematology",
  "hormones",
  "renal_function",
  "liver_function",
  "other",
] as const;

export type ObservationCategory = (typeof OBSERVATION_CATEGORIES)[number];
export const ObservationCategorySchema = z.enum(OBSERVATION_CATEGORIES);

/**
 * Canonical observation base_unit identifiers (each <= 20 chars to fit observation_definitions.base_unit)
 */
export const OBSERVATION_BASE_UNITS = [
  "mg_dl",
  "mmol_l",
  "percent",
  "ui_l",
  "ng_ml",
  "g_dl",
  "per_mm3",
  "millions_mm3",
  "meq_l",
  "ug_dl",
  "pg_ml",
  "ng_dl",
  "fl",
  "pg",
  "mg_l",
  "ml_min",
  "uui_ml",
  "mm_h",
  "unknown",
] as const;

export type ObservationBaseUnit = (typeof OBSERVATION_BASE_UNITS)[number];
export const ObservationBaseUnitSchema = z.enum(OBSERVATION_BASE_UNITS);

/**
 * Clinical interpretation status computed against reference intervals
 */
export type ClinicalInterpretation = "Normal" | "Low" | "High";

/**
 * Supported LLM Provider types
 */
export const LLMProviderType = {
  GOOGLE: "google",
  LOCAL: "local",
  MOCK: "mock",
} as const;

export type LLMProviderType = (typeof LLMProviderType)[keyof typeof LLMProviderType];
export const LLMProviderTypeSchema = z.nativeEnum(LLMProviderType);

/**
 * Active Gemini "Text-out" models with RPD > 0 for clinical exam extraction
 */
export const ExamExtractionModel = {
  // Tier 1: High daily volume (500 RPD, 15 RPM, 250k TPM)
  GEMINI_3_5_FLASH_LITE: "gemini-3.5-flash-lite",
  GEMINI_3_1_FLASH_LITE: "gemini-3.1-flash-lite",

  // Tier 2: Low daily volume / reasoning fallbacks (20 RPD, 5-10 RPM, 250k TPM)
  GEMINI_3_8_FLASH: "gemini-3.8-flash",
  GEMINI_3_6_FLASH: "gemini-3.6-flash",
  GEMINI_3_FLASH: "gemini-3-flash",
  GEMINI_2_5_FLASH_LITE: "gemini-2.5-flash-lite",
  GEMINI_2_5_FLASH: "gemini-2.5-flash",
} as const;

export type ExamExtractionModel = (typeof ExamExtractionModel)[keyof typeof ExamExtractionModel];
export const ExamExtractionModelSchema = z.nativeEnum(ExamExtractionModel);
export const DEFAULT_EXAM_EXTRACTION_MODEL = ExamExtractionModel.GEMINI_3_5_FLASH_LITE;

/**
 * Rate limit quota configuration for a specific LLM model
 */
export interface ModelQuota {
  rpm: number; // Requests per minute
  tpm: number; // Tokens per minute
  rpd: number; // Requests per day
}

/**
 * Lookup table of quotas per Gemini extraction model
 */
export const GEMINI_MODEL_QUOTAS: Record<ExamExtractionModel, ModelQuota> = {
  [ExamExtractionModel.GEMINI_3_5_FLASH_LITE]: { rpm: 15, tpm: 250_000, rpd: 500 },
  [ExamExtractionModel.GEMINI_3_1_FLASH_LITE]: { rpm: 15, tpm: 250_000, rpd: 500 },
  [ExamExtractionModel.GEMINI_3_8_FLASH]: { rpm: 5, tpm: 250_000, rpd: 20 },
  [ExamExtractionModel.GEMINI_3_6_FLASH]: { rpm: 5, tpm: 250_000, rpd: 20 },
  [ExamExtractionModel.GEMINI_3_FLASH]: { rpm: 5, tpm: 250_000, rpd: 20 },
  [ExamExtractionModel.GEMINI_2_5_FLASH_LITE]: { rpm: 10, tpm: 250_000, rpd: 20 },
  [ExamExtractionModel.GEMINI_2_5_FLASH]: { rpm: 5, tpm: 250_000, rpd: 20 },
};

/**
 * LLM usage metrics for technical tracking and billing
 */
export interface LLMUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

/**
 * Combined response from an LLM provider including usage and reproducibility metadata
 */
export interface LLMProviderResponse {
  data: LLMResult;
  usage?: LLMUsage;
  model?: string;
  prompt_version?: string;
  normalizer_version?: string;
}

/**
 * Runtime validation schema for a single extracted observation
 */
export const LLMObservationSchema = z.object({
  category: z.string().min(1),
  canonical_name: z.string().min(1),
  raw_name: z.string().min(1),
  loinc_code: z.string().optional(),
  raw_value: z.string(),
  raw_unit: z.string().optional(),
  material: z.string().optional(),
  normalized_value: z.number().optional(),
  base_unit: z.string().optional(),
  reference_low: z.number().optional(),
  reference_high: z.number().optional(),
});

export type LLMObservation = z.infer<typeof LLMObservationSchema>;

/**
 * Runtime validation schema for structured LLM extraction output
 */
export const LLMResultSchema = z.object({
  collection_date: z.string().min(1),
  lab_name: z.string().optional(),
  observations: z.array(LLMObservationSchema),
});

export interface LLMResult {
  collection_date: string;
  lab_name?: string;
  observations: LLMObservation[];
}
