import { GoogleGenAI, type Part, Type } from "@google/genai";
import {
  DEFAULT_EXAM_EXTRACTION_MODEL,
  DEFAULT_EXTRACTION_SEED,
  DEFAULT_EXTRACTION_TEMPERATURE,
  EXTRACTION_PROMPT_VERSION,
  type ExamExtractionModel,
  GEMINI_MODEL_QUOTAS,
  type LLMProviderResponse,
  LLMProviderType,
  type LLMResult,
  LLMResultSchema,
  type ModelQuota,
  NORMALIZER_VERSION,
  OBSERVATION_BASE_UNITS,
  OBSERVATION_CATEGORIES,
} from "@health-vitals/contracts";
import { getGeminiApiKeyEnv } from "../config/env.ts";
import { AppError } from "../errors/index.ts";
import type { Logger } from "../logger/interface.ts";
import {
  type CircuitBreaker,
  CircuitOpenError,
  executeWithResilience,
  isTransientError,
  type ResilienceConfig,
  type RetryOptions,
  resolveCircuitBreaker,
} from "../resilience/index.ts";
import { normalizeBiomarker } from "./biomarker-normalizer.ts";
import type { LLMProvider, MultimodalDocumentInput } from "./interface.ts";
import { reconcileObservationUnits } from "./unit-normalizer.ts";

function buildExtractionRulesLines(): string[] {
  const categoriesList = OBSERVATION_CATEGORIES.map((c) => `'${c}'`).join(", ");
  const baseUnitsList = OBSERVATION_BASE_UNITS.map((u) => `'${u}'`).join(", ");

  return [
    "Do not create multiple objects or an array. The object MUST contain a 'collection_date' in YYYY-MM-DD format. The 'lab_name' is optional.",
    "Aggregate ALL measurements from all sections of the report into a single 'observations' array.",
    "For each measurement, extract:",
    `- category: One of [${categoriesList}]`,
    "- canonical_name: A standardized, lowercase, snake_case English name for the measurement. ALWAYS use these exact canonical names when applicable: total_cholesterol, hdl_cholesterol, ldl_cholesterol, vldl_cholesterol, non_hdl_cholesterol, triglycerides, fasting_glucose, hba1c, estimated_average_glucose, insulin, homa_ir, creatinine, urea, uric_acid, egfr, albumin, total_protein, hemoglobin, hematocrit, erythrocytes, mcv, mch, mchc, rdw, mpv, leukocytes, neutrophils, lymphocytes, eosinophils, basophils, monocytes, platelets, ferritin, serum_iron, esr, ast, alt, ggt, tsh, free_t4, total_t4, free_t3, total_t3, total_testosterone, free_testosterone, estradiol, prolactin, dhea, vitamin_b12, vitamin_d, folic_acid, sodium, potassium, calcium, magnesium, zinc, hs_crp.",
    "- raw_name: Clear clinical name as it appears in the text. CRITICAL: If a row label is generic or ambiguous (such as 'TOTAL' under 'Contagem de Leucócitos' / 'LEUCOGRAMA' or 'PLAQUETAS'), qualify it with its parent section context (e.g. 'Leucócitos Totais', 'Plaquetas Totais', never bare 'TOTAL').",
    "- raw_value: The measured value as text.",
    "- raw_unit: The unit as text (e.g. 'milhões/mm³', '/mm³', 'mg/dL', 'g/dL', '%', 'U/L', 'mEq/L', 'µg/dL', 'ng/mL', 'pg/mL', 'µUI/mL', 'mg/L').",
    "- normalized_value: REQUIRED for all numeric measurements as a standard JSON number using '.' as decimal separator (e.g. '6.420' -> 6420, '3,67' -> 3.67). Omit only for non-numeric qualitative results (e.g. 'Negativo').",
    `- base_unit: One of [${baseUnitsList}].`,
    "- reference_low: Lower bound numeric value (if available and in the EXACT same unit and magnitude scale as normalized_value). Omit completely for one-sided bounds (e.g. '< 200' sets only reference_high: 200, never huge/sentinel numbers).",
    "- reference_high: Upper bound numeric value (if available and in the EXACT same unit and magnitude scale as normalized_value). Omit completely for one-sided bounds (e.g. '> 40' sets only reference_low: 40, never huge/sentinel numbers).",
    "- loinc_code: Standard LOINC code whenever known (e.g. '2093-3' Total Cholesterol, '2085-9' HDL, '2089-1' LDL, '2571-8' Triglycerides, '1558-6' Fasting Glucose, '4548-4' HbA1c, '2160-0' Creatinine, '3094-0' Urea, '62238-1' eGFR, '789-8' Erythrocytes, '6690-2' Leukocytes, '777-3' Platelets).",
    "- material: Specimen material.",
    "CRITICAL CLINICAL EXTRACTION RULES:",
    "1. UNIT & MAGNITUDE SCALE CONSISTENCY: normalized_value, reference_low, and reference_high MUST be in the EXACT same unit and order of magnitude. Pay special attention to Erythrocytes/Hemácias ('5130000 /mm³' vs '4.3 a 6.0 milhões/mm³' -> prefer 'milhões/mm³': 5.13 with 4.3–6.0) and Leukocytes/Platelets ('mil/mm³' or '10³/µL' vs '/mm³'). NEVER pair a percentage ('%') value with an absolute ('/mm³', '/µL') reference range.",
    "2. NUMBER FORMATTING (PT-BR & EN): Remove spaces used as thousand separators ('3 654' -> 3654, '140 000' -> 140000). In Brazilian lab cell counts/ranges, '.' followed by 3 digits is a thousand separator ('140.000 a 450.000/mm³' -> 140000 to 450000, '3.600 a 11.000/mm³' -> 3600 to 11000, '1.700 a 7.800' -> 1700 to 7800). Use '.' as decimal separator when the report uses ',' ('3,67' -> 3.67).",
    "3. DUAL-UNIT DIFFERENTIAL TABLES (e.g. Leucograma / WBC differential with both '%' and '/mm³' columns, or Eletroforese with '%' and 'g/dL'): Prefer extracting the ABSOLUTE count ('/mm³' or 'g/dL') when the reference range is given in that unit (e.g. extract Linfócitos = 2173 '/mm³' with reference 1000–4500, NOT 33.5 '%' with reference 1000–4500). If you also extract a relative '%' observation, suffix raw_name with '(%)' and canonical_name with '_percent', and omit reference_low/reference_high unless explicit '%' bounds exist.",
    "4. AGE/SEX REFERENCE RANGES: When multiple age-stratified reference ranges are listed (e.g. infants, children, 'Adultos'), choose the Adult ('Adultos') reference range unless the report explicitly indicates a pediatric patient.",
    "5. LABORATORY NAME (lab_name): Extract the performing clinical laboratory's name from header, footer, website domain, address, or technical director block (e.g., 'Laboratório Clementino Fraga'). NEVER extract the health insurance / 'Convênio' (such as 'Unimed', 'Unimed Fortaleza', 'Bradesco Saúde', 'Amil', 'SulAmérica') as lab_name.",
    "6. DATES: Ensure 'collection_date' is always valid and in 'YYYY-MM-DD' format. If only a year is found, use 'YYYY-01-01'.",
  ];
}

/**
 * Shared prompt builder for clinical exam extraction from extracted PDF text
 */
export function buildExtractionPrompt(extractedText: string, fileName: string): string {
  return [
    "Analyze the entire following lab report text and the provided file name. Return a SINGLE JSON object that represents the whole document.",
    ...buildExtractionRulesLines(),
    `File Name: ${fileName}`,
    `Text: ${extractedText}`,
  ].join("\n");
}

/**
 * Shared prompt builder for multimodal vision clinical exam extraction
 */
export function buildMultimodalExtractionPrompt(
  input: Omit<MultimodalDocumentInput, "buffer">,
): string {
  const lines = [
    `Visually inspect the entire attached clinical lab report (${input.documentCategory}, MIME type: ${input.mimeType}) and the provided file name. Return a SINGLE JSON object that represents the whole document.`,
    ...buildExtractionRulesLines(),
    `File Name: ${input.fileName}`,
  ];

  const supplementaryText = input.extractedText?.trim();
  if (supplementaryText) {
    lines.push("Supplementary extracted text (use alongside visual inspection):");
    lines.push(supplementaryText);
  }

  return lines.join("\n");
}

const GEMINI_EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  propertyOrdering: ["collection_date", "lab_name", "observations"],
  properties: {
    collection_date: {
      type: Type.STRING,
      description: "Date of the exam collection (e.g., YYYY-MM-DD).",
    },
    lab_name: { type: Type.STRING, description: "Name of the laboratory." },
    observations: {
      type: Type.ARRAY,
      description: "List of all measurements and their results.",
      items: {
        type: Type.OBJECT,
        propertyOrdering: [
          "category",
          "canonical_name",
          "raw_name",
          "raw_value",
          "raw_unit",
          "normalized_value",
          "base_unit",
          "reference_low",
          "reference_high",
          "loinc_code",
          "material",
        ],
        properties: {
          category: {
            type: Type.STRING,
            enum: [...OBSERVATION_CATEGORIES],
          },
          canonical_name: { type: Type.STRING },
          raw_name: {
            type: Type.STRING,
            description: "Name of the measurement as written in the report.",
          },
          loinc_code: { type: Type.STRING, description: "LOINC code, if available." },
          raw_value: {
            type: Type.STRING,
            description: "Value of the measurement, can be numeric or text.",
          },
          raw_unit: {
            type: Type.STRING,
            description: "Unit of the measurement, if available.",
          },
          normalized_value: {
            type: Type.NUMBER,
            description:
              "Numeric value of the measurement (required whenever raw_value is numeric; omit only for qualitative text).",
          },
          base_unit: {
            type: Type.STRING,
            enum: [...OBSERVATION_BASE_UNITS],
          },
          material: {
            type: Type.STRING,
            description: "Specimen material (e.g., Blood, Serum).",
          },
          reference_low: {
            type: Type.NUMBER,
            description: "Lower bound of the reference range.",
          },
          reference_high: {
            type: Type.NUMBER,
            description: "Upper bound of the reference range.",
          },
        },
        required: ["category", "canonical_name", "raw_name", "raw_value"],
      },
    },
  },
  required: ["collection_date", "observations"],
};

const CELL_COUNT_UNIT_PATTERN = /\/mm[³3]|\/[µu]l/i;
const NUMERIC_CANDIDATE_PATTERN = /^[+-]?\d[\d\s.,]*$/;
const NUMERIC_COMPACT_PATTERN = /^[+-]?\d+(?:[.,]\d+)*$/;
const MULTI_COMMA_THOUSAND_PATTERN = /^[+-]?\d{1,3}(?:,\d{3}){2,}$/;
const SINGLE_COMMA_THOUSAND_PATTERN = /^[+-]?[1-9]\d{0,2},\d{3}$/;
const MULTI_DOT_THOUSAND_PATTERN = /^[+-]?\d{1,3}(?:\.\d{3}){2,}$/;
const SINGLE_DOT_THOUSAND_PATTERN = /^[+-]?[1-9]\d{0,2}\.\d{3}$/;

function normalizeCommaOnly(noSpaces: string, isCellCountUnit: boolean): string {
  const isThousandGroup =
    MULTI_COMMA_THOUSAND_PATTERN.test(noSpaces) ||
    (SINGLE_COMMA_THOUSAND_PATTERN.test(noSpaces) && isCellCountUnit);
  return isThousandGroup ? noSpaces.replaceAll(",", "") : noSpaces.replace(",", ".");
}

function normalizeDotOnly(noSpaces: string, isCellCountUnit: boolean): string {
  const integerPart = Math.abs(Number(noSpaces.split(".")[0]));
  const isThousandGroup =
    MULTI_DOT_THOUSAND_PATTERN.test(noSpaces) ||
    (SINGLE_DOT_THOUSAND_PATTERN.test(noSpaces) && (isCellCountUnit || integerPart >= 10));
  return isThousandGroup ? noSpaces.replaceAll(".", "") : noSpaces;
}

function normalizeNumericString(noSpaces: string, isCellCountUnit: boolean): string {
  const hasDot = noSpaces.includes(".");
  const hasComma = noSpaces.includes(",");
  if (hasDot && hasComma) {
    return noSpaces.lastIndexOf(",") > noSpaces.lastIndexOf(".")
      ? noSpaces.replaceAll(".", "").replace(",", ".")
      : noSpaces.replaceAll(",", "");
  }
  if (hasComma) {
    return normalizeCommaOnly(noSpaces, isCellCountUnit);
  }
  if (hasDot) {
    return normalizeDotOnly(noSpaces, isCellCountUnit);
  }
  return noSpaces;
}

/**
 * Deterministically parses a numeric `raw_value` (supporting PT-BR and EN separators)
 * when the LLM omits `normalized_value`. Returns `undefined` for qualitative or relational text.
 */
export function parseNumericRawValue(rawValue: string, rawUnit?: string): number | undefined {
  const trimmed = rawValue.trim();
  if (!trimmed || !NUMERIC_CANDIDATE_PATTERN.test(trimmed)) {
    return undefined;
  }

  const noSpaces = trimmed.replace(/\s+/g, "");
  if (!NUMERIC_COMPACT_PATTERN.test(noSpaces)) {
    return undefined;
  }

  const isCellCountUnit = rawUnit !== undefined && CELL_COUNT_UNIT_PATTERN.test(rawUnit);
  const parsed = Number(normalizeNumericString(noSpaces, isCellCountUnit));
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Recursively strips null, undefined, and non-finite numeric values from objects
 * so optional Zod fields validate cleanly.
 */
function stripNulls(value: unknown): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (Array.isArray(value)) {
    return value.map(stripNulls);
  }
  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = stripNulls(v);
      if (cleaned !== undefined) {
        result[k] = cleaned;
      }
    }
    return result;
  }
  return value;
}

/**
 * Merges an array of LLM result items into a single candidate object
 */
function mergeArrayResponse(items: unknown[], logger: Logger): Record<string, unknown> {
  logger.error("LLM returned an array, merging into a single result.", {
    count: items.length,
  });
  if (items.length === 0) {
    throw new AppError("LLM returned an empty array.", 502);
  }

  const firstItem = (items[0] ?? {}) as Record<string, unknown>;
  const allObservations = items.flatMap((item) => {
    const record = (item ?? {}) as Record<string, unknown>;
    const obs = record.observations ?? record.measurements;
    return Array.isArray(obs) ? obs : [];
  });

  return {
    collection_date:
      typeof firstItem.collection_date === "string" && firstItem.collection_date.length > 0
        ? firstItem.collection_date
        : new Date().toISOString().split("T")[0],
    lab_name: typeof firstItem.lab_name === "string" ? firstItem.lab_name : undefined,
    observations: allObservations,
  };
}

/**
 * Shared parser, validator, biomarker canonicalizer, and deterministic unit/scale reconciler
 * for structured LLM JSON responses.
 */
export function parseExtractionResponse(
  jsonText: string | undefined,
  prompt: string,
  logger: Logger,
): LLMResult {
  if (!jsonText) {
    logger.error("LLM returned empty or invalid response.", { prompt });
    throw new AppError("LLM failed to return structured JSON.", 502);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonText);
  } catch {
    logger.error("Failed to parse LLM JSON response", { jsonText });
    throw new AppError("LLM returned malformed JSON.", 502);
  }

  let candidate: Record<string, unknown>;
  if (Array.isArray(parsedJson)) {
    candidate = mergeArrayResponse(parsedJson, logger);
  } else if (parsedJson && typeof parsedJson === "object") {
    candidate = parsedJson as Record<string, unknown>;
  } else {
    throw new AppError("LLM returned malformed JSON.", 502);
  }

  if (typeof candidate.collection_date !== "string" || candidate.collection_date.trim() === "") {
    throw new AppError("LLM failed to return a collection_date.", 502);
  }

  const sanitized = stripNulls(candidate);
  const validated = LLMResultSchema.safeParse(sanitized);
  if (!validated.success) {
    logger.error("LLM response failed schema validation", {
      issues: validated.error.issues,
    });
    throw new AppError("LLM response failed schema validation.", 502);
  }

  // 1. Canonicalize biomarker name/LOINC/category via LOINC & clinical alias registry
  // 2. Reconcile units, 10^6 / 10^3 hematology scales, safe molar/mass conversions, and bound guards
  const observations = validated.data.observations.map((obs) => {
    const normalized = normalizeBiomarker({
      canonicalName: obs.canonical_name,
      loincCode: obs.loinc_code,
      rawName: obs.raw_name,
      rawUnit: obs.raw_unit,
      baseUnit: obs.base_unit,
    });

    const enriched = {
      ...obs,
      canonical_name: normalized.canonicalName,
      category: normalized.category ?? obs.category,
      loinc_code: normalized.loincCode ?? obs.loinc_code,
    };

    if (enriched.normalized_value === undefined) {
      const parsedValue = parseNumericRawValue(enriched.raw_value, enriched.raw_unit);
      if (parsedValue !== undefined) {
        enriched.normalized_value = parsedValue;
      }
    }

    return reconcileObservationUnits(enriched, logger);
  });

  return {
    ...validated.data,
    observations,
  };
}

export type GeminiClientLike = Pick<GoogleGenAI, "models">;

/**
 * Gemini LLM provider for deterministic health report parsing
 */
export class GeminiProvider implements LLMProvider {
  public readonly provider = LLMProviderType.GOOGLE;
  public readonly model: ExamExtractionModel;
  private ai: GeminiClientLike;
  private logger: Logger;
  private readonly circuitBreaker: CircuitBreaker;
  private readonly retryOptions?: Omit<RetryOptions, "signal">;

  constructor(
    logger: Logger,
    apiKey?: string,
    model: ExamExtractionModel = DEFAULT_EXAM_EXTRACTION_MODEL,
    client?: GeminiClientLike,
    resilience?: ResilienceConfig,
  ) {
    this.logger = logger;
    this.model = model;
    this.retryOptions = resilience?.retry;
    this.circuitBreaker = resolveCircuitBreaker(resilience?.circuitBreaker, {
      name: "gemini",
      isFailure: isTransientError,
    });
    if (client) {
      this.ai = client;
      return;
    }
    const key = apiKey ?? getGeminiApiKeyEnv();
    if (!key) {
      throw new Error("GEMINI_API_KEY is required for GeminiProvider");
    }
    this.ai = new GoogleGenAI({ apiKey: key });
  }

  getQuota(): ModelQuota | null {
    return GEMINI_MODEL_QUOTAS[this.model];
  }

  private async executeGenerateContent(
    parts: Part[],
    promptLabel: string,
  ): Promise<LLMProviderResponse> {
    try {
      const response = await executeWithResilience(
        () =>
          this.ai.models.generateContent({
            model: this.model,
            contents: [{ role: "user", parts }],
            config: {
              temperature: DEFAULT_EXTRACTION_TEMPERATURE,
              seed: DEFAULT_EXTRACTION_SEED,
              responseMimeType: "application/json",
              responseSchema: GEMINI_EXTRACTION_RESPONSE_SCHEMA,
            },
          }),
        {
          circuitBreaker: this.circuitBreaker,
          retry: this.retryOptions,
        },
      );

      const usage = response.usageMetadata
        ? {
            prompt_tokens: response.usageMetadata.promptTokenCount ?? 0,
            completion_tokens: response.usageMetadata.candidatesTokenCount ?? 0,
            total_tokens: response.usageMetadata.totalTokenCount ?? 0,
          }
        : undefined;

      const jsonText = response.candidates?.[0]?.content?.parts?.[0]?.text;
      const finalData = parseExtractionResponse(jsonText, promptLabel, this.logger);

      return {
        data: finalData,
        usage,
        model: this.model,
        prompt_version: EXTRACTION_PROMPT_VERSION,
        normalizer_version: NORMALIZER_VERSION,
      };
    } catch (error: unknown) {
      if (error instanceof CircuitOpenError || error instanceof AppError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error("Error connecting to Gemini API.", { error: message });
      throw new AppError("Error communicating with LLM provider.", 502);
    }
  }

  async processDocument(extractedText: string, fileName: string): Promise<LLMProviderResponse> {
    const prompt = buildExtractionPrompt(extractedText, fileName);
    return this.executeGenerateContent([{ text: prompt }], prompt);
  }

  async processMultimodalDocument(input: MultimodalDocumentInput): Promise<LLMProviderResponse> {
    const prompt = buildMultimodalExtractionPrompt({
      mimeType: input.mimeType,
      fileName: input.fileName,
      extractedText: input.extractedText,
      documentCategory: input.documentCategory,
    });
    const parts: Part[] = [
      {
        inlineData: {
          mimeType: input.mimeType,
          data: input.buffer.toString("base64"),
        },
      },
      { text: prompt },
    ];
    return this.executeGenerateContent(parts, prompt);
  }
}
