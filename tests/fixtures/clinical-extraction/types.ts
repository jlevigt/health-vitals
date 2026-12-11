import type { ClinicalInterpretation } from "../../../packages/contracts/src/llm.ts";

export interface ExpectedCanonicalObservation {
  canonical_name: string;
  loinc_code?: string;
  raw_unit: string;
  base_unit: string;
  normalized_value: number;
  /** Floating-point tolerance when comparing converted SI values (defaults to 0.01) */
  tolerance?: number;
  reference_low?: number;
  reference_high?: number;
  interpretation: ClinicalInterpretation;
}

export interface ClinicalExtractionFixture {
  id: string;
  labLayout: string;
  fileName: string;
  anonymizedText: string;
  /** Simulated raw LLM JSON output (including realistic scale/unit failure modes before normalization) */
  simulatedLlmResponse: Record<string, unknown>;
  expected: {
    collection_date: string;
    lab_name: string;
    observations: ExpectedCanonicalObservation[];
  };
}
