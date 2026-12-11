import { describe, expect, it } from "bun:test";
import type { LLMObservation } from "../packages/contracts/src/llm.ts";
import {
  buildExtractionPrompt,
  computeClinicalInterpretation,
  createLogger,
  parseExtractionResponse,
} from "../packages/platform/src/index.ts";
import {
  CLINICAL_EXTRACTION_FIXTURES,
  type ExpectedCanonicalObservation,
} from "./fixtures/clinical-extraction/index.ts";

const silentLogger = createLogger({ name: "clinical-extraction-harness", level: "silent" });
const CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;

function assertOptionalWithinTolerance(
  actual: number | undefined,
  expected: number | undefined,
  tolerance: number,
): void {
  if (expected === undefined) {
    expect(actual).toBeUndefined();
    return;
  }
  expect(actual).toBeDefined();
  expect(Math.abs((actual ?? 0) - expected)).toBeLessThanOrEqual(tolerance);
}

function assertObservationMatchesExpected(
  actual: LLMObservation | undefined,
  expectedObs: ExpectedCanonicalObservation,
): void {
  expect(actual).toBeDefined();
  if (!actual) {
    return;
  }

  if (expectedObs.loinc_code !== undefined) {
    expect(actual.loinc_code).toBe(expectedObs.loinc_code);
  }
  expect(actual.raw_unit).toBe(expectedObs.raw_unit);
  expect(actual.base_unit).toBe(expectedObs.base_unit);

  const tolerance = expectedObs.tolerance ?? 0.01;
  assertOptionalWithinTolerance(actual.normalized_value, expectedObs.normalized_value, tolerance);
  assertOptionalWithinTolerance(actual.reference_low, expectedObs.reference_low, tolerance);
  assertOptionalWithinTolerance(actual.reference_high, expectedObs.reference_high, tolerance);

  const interpretation = computeClinicalInterpretation(
    actual.normalized_value,
    actual.reference_low,
    actual.reference_high,
  );
  expect(interpretation).toBe(expectedObs.interpretation);
}

describe("Golden-Dataset Clinical Extraction Regression Harness", () => {
  for (const fixture of CLINICAL_EXTRACTION_FIXTURES) {
    describe(`[${fixture.id}] ${fixture.labLayout}`, () => {
      const prompt = buildExtractionPrompt(fixture.anonymizedText, fixture.fileName);
      const rawJson = JSON.stringify(fixture.simulatedLlmResponse);

      it("contains zero real PII patterns (CPF guard)", () => {
        expect(fixture.anonymizedText).not.toMatch(CPF_PATTERN);
        expect(rawJson).not.toMatch(CPF_PATTERN);
      });

      it("produces deterministic deep-equal results across repeated runs", () => {
        const firstRun = parseExtractionResponse(rawJson, prompt, silentLogger);
        const secondRun = parseExtractionResponse(rawJson, prompt, silentLogger);
        expect(secondRun).toEqual(firstRun);
      });

      it("canonicalizes LOINC/names, reconciles units/scales, and produces zero false High/Low flags", () => {
        const result = parseExtractionResponse(rawJson, prompt, silentLogger);

        expect(result.collection_date).toBe(fixture.expected.collection_date);
        expect(result.lab_name).toBe(fixture.expected.lab_name);
        expect(result.observations).toHaveLength(fixture.expected.observations.length);

        for (const expectedObs of fixture.expected.observations) {
          const actual = result.observations.find(
            (o) => o.canonical_name === expectedObs.canonical_name,
          );
          assertObservationMatchesExpected(actual, expectedObs);
        }
      });
    });
  }

  it("maintains longitudinal unit, LOINC, and canonical_name parity across 2024 legacy, 2026 redesigned, and SI layouts", () => {
    const parsedById = new Map(
      CLINICAL_EXTRACTION_FIXTURES.map((fixture) => {
        const prompt = buildExtractionPrompt(fixture.anonymizedText, fixture.fileName);
        return [
          fixture.id,
          parseExtractionResponse(
            JSON.stringify(fixture.simulatedLlmResponse),
            prompt,
            silentLogger,
          ),
        ];
      }),
    );

    const legacy = parsedById.get("clementino-fraga-2024-legacy");
    const redesigned = parsedById.get("clementino-fraga-2026-redesigned");
    const si = parsedById.get("international-si-panel");

    expect(legacy).toBeDefined();
    expect(redesigned).toBeDefined();
    expect(si).toBeDefined();

    const sharedBiomarkers = [
      "erythrocytes",
      "leukocytes",
      "platelets",
      "fasting_glucose",
      "hdl_cholesterol",
      "ast",
      "alt",
    ];

    for (const canonicalName of sharedBiomarkers) {
      const legacyObs = legacy?.observations.find((o) => o.canonical_name === canonicalName);
      const redesignedObs = redesigned?.observations.find(
        (o) => o.canonical_name === canonicalName,
      );
      const siObs = si?.observations.find((o) => o.canonical_name === canonicalName);

      expect(legacyObs).toBeDefined();
      expect(redesignedObs).toBeDefined();
      expect(siObs).toBeDefined();

      expect(legacyObs?.loinc_code).toBe(redesignedObs?.loinc_code);
      expect(legacyObs?.loinc_code).toBe(siObs?.loinc_code);

      expect(legacyObs?.raw_unit).toBe(redesignedObs?.raw_unit);
      expect(legacyObs?.raw_unit).toBe(siObs?.raw_unit);

      expect(legacyObs?.base_unit).toBe(redesignedObs?.base_unit);
      expect(legacyObs?.base_unit).toBe(siObs?.base_unit);
    }
  });
});
