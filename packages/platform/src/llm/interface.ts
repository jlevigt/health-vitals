import type {
  DocumentCategory,
  LLMProviderResponse,
  LLMProviderType,
  ModelQuota,
  SupportedFileMimeType,
} from "@health-vitals/contracts";

/**
 * Input payload for multimodal vision-based document extraction
 */
export interface MultimodalDocumentInput {
  buffer: Buffer;
  mimeType: SupportedFileMimeType;
  fileName: string;
  extractedText?: string;
  documentCategory: DocumentCategory;
}

/**
 * LLM provider interface for dependency injection
 */
export interface LLMProvider {
  /**
   * Provider type identifier ("google" | "local" | "mock")
   */
  readonly provider: LLMProviderType;

  /**
   * Active model identifier
   */
  readonly model: string;

  /**
   * Returns rate limit quota for the active model, or null if rate limiting is bypassed
   */
  getQuota(): ModelQuota | null;

  /**
   * Process a document and extract structured health data
   * @param extractedText The text extracted from the PDF
   * @param fileName The original filename of the document
   * @returns Structured health data and technical usage metrics
   */
  processDocument(extractedText: string, fileName: string): Promise<LLMProviderResponse>;

  /**
   * Optionally process a document or image via multimodal vision extraction.
   * Providers without vision support may omit this method.
   */
  processMultimodalDocument?(input: MultimodalDocumentInput): Promise<LLMProviderResponse>;
}
