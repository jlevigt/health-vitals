import {
  type DocumentCategory,
  EXTRACTION_PROMPT_VERSION,
  type LLMProviderResponse,
  LLMProviderType,
  type ModelQuota,
  NORMALIZER_VERSION,
} from "@health-vitals/contracts";
import type { LLMProvider, MultimodalDocumentInput } from "./interface.ts";

/**
 * Mock LLM provider for testing and development without API key
 */
export class MockLLMProvider implements LLMProvider {
  public readonly provider = LLMProviderType.MOCK;
  public readonly model = "mock-model";

  getQuota(): ModelQuota | null {
    return null;
  }

  private buildMockResponse(
    fileName: string,
    documentCategory?: DocumentCategory,
  ): LLMProviderResponse {
    const labPrefix = documentCategory ? `Mock Vision Lab (${documentCategory})` : "Mock Lab";
    return {
      model: this.model,
      prompt_version: EXTRACTION_PROMPT_VERSION,
      normalizer_version: NORMALIZER_VERSION,
      usage: {
        prompt_tokens: 100,
        completion_tokens: 50,
        total_tokens: 150,
      },
      data: {
        collection_date: new Date().toISOString().split("T")[0],
        lab_name: `${labPrefix} from ${fileName}`,
        observations: [
          {
            category: "glucose_metabolism",
            canonical_name: "glucose",
            raw_name: "Glicose",
            raw_value: "95.0",
            raw_unit: "mg/dL",
            reference_low: 70,
            reference_high: 99,
            normalized_value: 95.0,
            base_unit: "mg_dl",
          },
          {
            category: "lipid_panel",
            canonical_name: "total_cholesterol",
            raw_name: "Colesterol Total",
            raw_value: "180.0",
            raw_unit: "mg/dL",
            reference_high: 200,
            normalized_value: 180.0,
            base_unit: "mg_dl",
          },
          {
            category: "lipid_panel",
            canonical_name: "hdl_cholesterol",
            raw_name: "HDL Colesterol",
            raw_value: "45.0",
            raw_unit: "mg/dL",
            reference_low: 40,
            reference_high: 60,
            normalized_value: 45.0,
            base_unit: "mg_dl",
          },
        ],
      },
    };
  }

  async processDocument(_extractedText: string, fileName: string): Promise<LLMProviderResponse> {
    // Simulate API response time
    await new Promise((resolve) => setTimeout(resolve, 500));
    return this.buildMockResponse(fileName);
  }

  async processMultimodalDocument(input: MultimodalDocumentInput): Promise<LLMProviderResponse> {
    return this.buildMockResponse(input.fileName, input.documentCategory);
  }
}
