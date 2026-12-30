/**
 * Real Google Gemini QA Evaluation Suite
 *
 * Strictly opt-in (`RUN_LLM_EVALS=true`), zero DB/RabbitMQ/MinIO required,
 * and reads `GEMINI_API_KEY` (configure your `health-vitals-qa` key value
 * locally in `.env` or via the GitHub `qa` Environment).
 */

import { beforeAll, describe, expect, it } from "bun:test";
import { extractTextFromPdf } from "../../apps/worker/src/consumers/ai-extraction/pdf-extractor.ts";
import { DocumentCategory } from "../../packages/contracts/src/file.ts";
import {
  DEFAULT_EXAM_EXTRACTION_MODEL,
  type ExamExtractionModel,
  LLMResultSchema,
} from "../../packages/contracts/src/llm.ts";
import {
  computeClinicalInterpretation,
  createLogger,
  GeminiProvider,
} from "../../packages/platform/src/index.ts";
import { buildSyntheticPngBuffer } from "../fixtures/images/index.ts";
import {
  buildMultiPageNoisyLabReportPdf,
  buildScannedImageOnlyPdf,
  buildStandardLabReportPdf,
  MULTIPAGE_NOISY_EXPECTED,
  STANDARD_LAB_REPORT_EXPECTED,
  type SyntheticReportExpectation,
} from "../fixtures/pdfs/index.ts";

const describeEval = process.env.RUN_LLM_EVALS === "true" ? describe : describe.skip;

function assertEvalResultMatches(
  rawResult: unknown,
  expectation: SyntheticReportExpectation,
): void {
  const result = LLMResultSchema.parse(rawResult);

  expect(result.collection_date).toBe(expectation.collection_date);
  expect(result.lab_name).toBeDefined();
  expect(result.lab_name ?? "").toMatch(expectation.lab_name_pattern);
  if (expectation.forbidden_lab_name_pattern) {
    expect(result.lab_name ?? "").not.toMatch(expectation.forbidden_lab_name_pattern);
  }

  for (const expectedObs of expectation.observations) {
    const actual = result.observations.find(
      (obs) => obs.canonical_name === expectedObs.canonical_name,
    );
    expect(actual).toBeDefined();
    if (!actual) continue;

    expect(actual.normalized_value).toBeDefined();
    if (actual.normalized_value === undefined) continue;

    expect(Math.abs(actual.normalized_value - expectedObs.normalized_value)).toBeLessThanOrEqual(
      expectedObs.tolerance,
    );
    const interpretation = computeClinicalInterpretation(
      actual.normalized_value,
      actual.reference_low,
      actual.reference_high,
    );
    expect(interpretation).toBe(expectedObs.interpretation);
  }
}

describeEval("Gemini QA Clinical Extraction Evaluations", () => {
  let provider: GeminiProvider;

  beforeAll(() => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is required when RUN_LLM_EVALS=true.");
    }

    const modelOverride = process.env.GEMINI_EVAL_MODEL?.trim() || process.env.GEMINI_MODEL?.trim();
    const model = (modelOverride || DEFAULT_EXAM_EXTRACTION_MODEL) as ExamExtractionModel;
    const logger = createLogger({ name: "llm-eval", level: "silent" });
    provider = new GeminiProvider(logger, apiKey, model);
  });

  it("extracts accurate structured biomarkers from the standard synthetic lab report PDF", async () => {
    const text = await extractTextFromPdf(buildStandardLabReportPdf("qa-eval"));
    const response = await provider.processDocument(text, "standard-lab-report.pdf");

    assertEvalResultMatches(response.data, STANDARD_LAB_REPORT_EXPECTED);
  }, 120_000);

  it("extracts both pages cleanly from the noisy PT-BR PDF without picking Convenio as lab_name", async () => {
    const text = await extractTextFromPdf(buildMultiPageNoisyLabReportPdf());
    const response = await provider.processDocument(text, "multipage-noisy-report.pdf");

    assertEvalResultMatches(response.data, MULTIPAGE_NOISY_EXPECTED);
  }, 120_000);

  it("handles multimodal SCANNED_PDF extraction via Gemini vision inlineData", async () => {
    const response = await provider.processMultimodalDocument({
      buffer: buildScannedImageOnlyPdf(),
      mimeType: "application/pdf",
      fileName: "scanned-report.pdf",
      documentCategory: DocumentCategory.SCANNED_PDF,
    });

    const parsed = LLMResultSchema.parse(response.data);
    expect(typeof parsed.collection_date).toBe("string");
    expect(Array.isArray(parsed.observations)).toBe(true);
  }, 120_000);

  it("handles multimodal IMAGE extraction via Gemini vision inlineData", async () => {
    const response = await provider.processMultimodalDocument({
      buffer: buildSyntheticPngBuffer(),
      mimeType: "image/png",
      fileName: "lab-report.png",
      documentCategory: DocumentCategory.IMAGE,
    });

    const parsed = LLMResultSchema.parse(response.data);
    expect(typeof parsed.collection_date).toBe("string");
    expect(Array.isArray(parsed.observations)).toBe(true);
  }, 120_000);
});
