import { afterEach, describe, expect, it, mock } from "bun:test";
import {
  DEFAULT_EXTRACTION_SEED,
  DEFAULT_EXTRACTION_TEMPERATURE,
  DocumentCategory,
  EXTRACTION_PROMPT_VERSION,
  ExamExtractionModel,
  LLMProviderType,
  NORMALIZER_VERSION,
} from "@health-vitals/contracts";
import { AppError } from "../errors/index.ts";
import { createLogger } from "../logger/index.ts";
import { CircuitOpenError } from "../resilience/index.ts";
import { createLLMProvider } from "./factory.ts";
import { type GeminiClientLike, GeminiProvider, parseExtractionResponse } from "./gemini.ts";
import { MockLLMProvider } from "./mock.ts";
import { OllamaProvider } from "./ollama.ts";
import { computeClinicalInterpretation } from "./unit-normalizer.ts";

const silentLogger = createLogger({ name: "llm-test", level: "silent" });

describe("Platform LLM Providers & Factory", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("createLLMProvider", () => {
    it("should create GeminiProvider with default model when provider is 'google'", () => {
      const provider = createLLMProvider(
        {
          provider: LLMProviderType.GOOGLE,
          geminiApiKey: "test-api-key",
        },
        silentLogger,
      );

      expect(provider).toBeInstanceOf(GeminiProvider);
      expect(provider.provider).toBe(LLMProviderType.GOOGLE);
      expect(provider.model).toBe(ExamExtractionModel.GEMINI_3_5_FLASH_LITE);
      expect(provider.getQuota()).toEqual({
        rpm: 15,
        tpm: 250_000,
        rpd: 500,
      });
    });

    it("should create GeminiProvider with selected Tier 2 model and quota", () => {
      const provider = createLLMProvider(
        {
          provider: LLMProviderType.GOOGLE,
          geminiApiKey: "test-api-key",
          geminiModel: ExamExtractionModel.GEMINI_3_8_FLASH,
        },
        silentLogger,
      );

      expect(provider).toBeInstanceOf(GeminiProvider);
      expect(provider.model).toBe(ExamExtractionModel.GEMINI_3_8_FLASH);
      expect(provider.getQuota()).toEqual({
        rpm: 5,
        tpm: 250_000,
        rpd: 20,
      });
    });

    it("should fail fast when provider is 'google' and geminiApiKey is missing", () => {
      expect(() =>
        createLLMProvider(
          {
            provider: LLMProviderType.GOOGLE,
          },
          silentLogger,
        ),
      ).toThrow("GEMINI_API_KEY is required when LLM_PROVIDER is 'google'");
    });

    it("should create OllamaProvider with null quota when provider is 'local'", () => {
      const provider = createLLMProvider(
        {
          provider: LLMProviderType.LOCAL,
          ollamaBaseUrl: "http://127.0.0.1:11434",
          ollamaModel: "llama3.2",
        },
        silentLogger,
      );

      expect(provider).toBeInstanceOf(OllamaProvider);
      expect(provider.provider).toBe(LLMProviderType.LOCAL);
      expect(provider.model).toBe("llama3.2");
      expect(provider.getQuota()).toBeNull();
    });

    it("should create MockLLMProvider with null quota when provider is 'mock'", () => {
      const provider = createLLMProvider(
        {
          provider: LLMProviderType.MOCK,
        },
        silentLogger,
      );

      expect(provider).toBeInstanceOf(MockLLMProvider);
      expect(provider.provider).toBe(LLMProviderType.MOCK);
      expect(provider.model).toBe("mock-model");
      expect(provider.getQuota()).toBeNull();
    });
  });

  describe("GeminiProvider", () => {
    it("should enforce deterministic config (temperature=0, seed, responseSchema inside config) and reconcile scales", async () => {
      let capturedRequest: Record<string, unknown> | undefined;

      const stubClient = {
        models: {
          generateContent: mock(async (params: Record<string, unknown>) => {
            capturedRequest = params;
            return {
              usageMetadata: {
                promptTokenCount: 250,
                candidatesTokenCount: 110,
                totalTokenCount: 360,
              },
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          collection_date: "2024-02-22",
                          lab_name: "Laboratório Clementino Fraga",
                          observations: [
                            {
                              category: "hematology",
                              canonical_name: "hemacias",
                              raw_name: "Hemácias",
                              raw_value: "5130000",
                              raw_unit: "/mm³",
                              normalized_value: 5130000,
                              base_unit: "unknown",
                              reference_low: 4.3,
                              reference_high: 6.0,
                            },
                          ],
                        }),
                      },
                    ],
                  },
                },
              ],
            };
          }),
        },
      } as unknown as GeminiClientLike;

      const gemini = new GeminiProvider(
        silentLogger,
        undefined,
        ExamExtractionModel.GEMINI_3_5_FLASH_LITE,
        stubClient,
      );

      const result = await gemini.processDocument("Hemácias | 5130000/mm³", "exam.pdf");

      const config = capturedRequest?.config as Record<string, unknown> | undefined;
      expect(config?.temperature).toBe(DEFAULT_EXTRACTION_TEMPERATURE);
      expect(config?.seed).toBe(DEFAULT_EXTRACTION_SEED);
      expect(config?.responseMimeType).toBe("application/json");
      expect(config?.responseSchema).toBeDefined();
      const responseSchema = config?.responseSchema as {
        propertyOrdering?: string[];
        properties?: {
          observations?: {
            items?: { propertyOrdering?: string[] };
          };
        };
      };
      expect(responseSchema.propertyOrdering).toEqual([
        "collection_date",
        "lab_name",
        "observations",
      ]);
      const itemOrder = responseSchema.properties?.observations?.items?.propertyOrdering ?? [];
      expect(itemOrder.indexOf("raw_value")).toBeGreaterThanOrEqual(0);
      expect(itemOrder.indexOf("raw_unit")).toBeGreaterThan(itemOrder.indexOf("raw_value"));
      expect(itemOrder.indexOf("normalized_value")).toBeGreaterThan(itemOrder.indexOf("raw_unit"));
      expect(capturedRequest?.responseSchema).toBeUndefined();

      expect(result.prompt_version).toBe(EXTRACTION_PROMPT_VERSION);
      expect(result.normalizer_version).toBe(NORMALIZER_VERSION);
      expect(result.usage).toEqual({
        prompt_tokens: 250,
        completion_tokens: 110,
        total_tokens: 360,
      });

      const rbc = result.data.observations[0];
      expect(rbc.canonical_name).toBe("erythrocytes");
      expect(rbc.loinc_code).toBe("789-8");
      expect(rbc.normalized_value).toBe(5.13);
      expect(rbc.raw_unit).toBe("milhões/mm³");
      expect(rbc.base_unit).toBe("millions_mm3");
      expect(rbc.reference_low).toBe(4.3);
      expect(rbc.reference_high).toBe(6.0);
      expect(
        computeClinicalInterpretation(rbc.normalized_value, rbc.reference_low, rbc.reference_high),
      ).toBe("Normal");
    });

    it("should strip non-finite JSON numbers (Infinity / -Infinity) while preserving finite bounds", () => {
      const rawJson =
        '{"collection_date":"2026-12-15","lab_name":"Binderlex Diagnostics","observations":[{"category":"lipid_panel","canonical_name":"total_cholesterol","raw_name":"Colesterol Total","raw_value":"182.0","raw_unit":"mg/dL","normalized_value":182,"base_unit":"mg_dl","reference_low":-1e309,"reference_high":200},{"category":"lipid_panel","canonical_name":"hdl_cholesterol","raw_name":"HDL Colesterol","raw_value":"52.0","raw_unit":"mg/dL","normalized_value":52,"base_unit":"mg_dl","reference_low":40,"reference_high":1e309}]}';

      const result = parseExtractionResponse(rawJson, "test prompt", silentLogger);
      expect(result.observations).toHaveLength(2);

      const total = result.observations[0];
      expect(total.reference_low).toBeUndefined();
      expect(total.reference_high).toBe(200);
      expect(total.normalized_value).toBe(182);

      const hdl = result.observations[1];
      expect(hdl.reference_low).toBe(40);
      expect(hdl.reference_high).toBeUndefined();
      expect(hdl.normalized_value).toBe(52);
    });

    it("should deterministically parse missing normalized_value from numeric raw_value and leave qualitative text undefined", () => {
      const rawJson = JSON.stringify({
        collection_date: "2026-11-08",
        lab_name: "Laboratorio Sintetico Central",
        observations: [
          {
            category: "hematology",
            canonical_name: "leukocytes",
            raw_name: "Leucocitos Totais",
            raw_value: "6.420",
            raw_unit: "/mm3",
            base_unit: "per_mm3",
            reference_low: 3600,
            reference_high: 11000,
          },
          {
            category: "hematology",
            canonical_name: "platelets",
            raw_name: "Plaquetas Totais",
            raw_value: "245.000",
            raw_unit: "/mm3",
            base_unit: "per_mm3",
            reference_low: 140000,
            reference_high: 450000,
          },
          {
            category: "liver_function",
            canonical_name: "albumin",
            raw_name: "Albumina Serica",
            raw_value: "3,67",
            raw_unit: "g/dL",
            base_unit: "g_dl",
            reference_low: 3.5,
            reference_high: 5.2,
          },
          {
            category: "liver_function",
            canonical_name: "ast",
            raw_name: "AST (TGO)",
            raw_value: "24",
            raw_unit: "U/L",
            base_unit: "ui_l",
            reference_high: 40,
          },
          {
            category: "other",
            canonical_name: "qualitative_marker",
            raw_name: "Marcador Qualitativo",
            raw_value: "Negativo",
          },
          {
            category: "other",
            canonical_name: "below_limit_marker",
            raw_name: "Marcador Abaixo Limite",
            raw_value: "< 0.5",
            raw_unit: "mg/L",
          },
        ],
      });

      const result = parseExtractionResponse(rawJson, "test prompt", silentLogger);

      expect(
        result.observations.find((o) => o.canonical_name === "leukocytes")?.normalized_value,
      ).toBe(6420);
      expect(
        result.observations.find((o) => o.canonical_name === "platelets")?.normalized_value,
      ).toBe(245000);
      expect(
        result.observations.find((o) => o.canonical_name === "albumin")?.normalized_value,
      ).toBe(3.67);
      expect(result.observations.find((o) => o.canonical_name === "ast")?.normalized_value).toBe(
        24,
      );
      expect(
        result.observations.find((o) => o.canonical_name === "qualitative_marker")
          ?.normalized_value,
      ).toBeUndefined();
      expect(
        result.observations.find((o) => o.canonical_name === "below_limit_marker")
          ?.normalized_value,
      ).toBeUndefined();
    });

    it("should retry transient 503 errors and succeed using resilience config", async () => {
      const delays: number[] = [];
      let calls = 0;

      const stubClient = {
        models: {
          generateContent: mock(async () => {
            calls += 1;
            if (calls === 1) {
              throw Object.assign(new Error("Service unavailable"), { status: 503 });
            }
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          collection_date: "2026-12-01",
                          observations: [],
                        }),
                      },
                    ],
                  },
                },
              ],
            };
          }),
        },
      } as unknown as GeminiClientLike;

      const gemini = new GeminiProvider(
        silentLogger,
        undefined,
        ExamExtractionModel.GEMINI_3_5_FLASH_LITE,
        stubClient,
        {
          retry: {
            maxRetries: 2,
            baseDelayMs: 50,
            maxDelayMs: 200,
            random: () => 1,
            sleep: async (ms) => {
              delays.push(ms);
            },
          },
        },
      );

      const result = await gemini.processDocument("text", "exam.pdf");
      expect(result.data.collection_date).toBe("2026-12-01");
      expect(calls).toBe(2);
      expect(delays).toEqual([50]);
    });

    it("should never retry 429 or 400 errors from Gemini", async () => {
      for (const status of [400, 429]) {
        const sleep = mock(async () => {});
        const generateContent = mock(async () => {
          throw Object.assign(new Error(`HTTP ${status}`), { status });
        });
        const stubClient = { models: { generateContent } } as unknown as GeminiClientLike;

        const gemini = new GeminiProvider(
          silentLogger,
          undefined,
          ExamExtractionModel.GEMINI_3_5_FLASH_LITE,
          stubClient,
          { retry: { maxRetries: 3, sleep } },
        );

        await expect(gemini.processDocument("text", "exam.pdf")).rejects.toBeInstanceOf(AppError);
        expect(generateContent).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
      }
    });

    it("should open circuit breaker after repeated transient failures and fail fast", async () => {
      const generateContent = mock(async () => {
        throw Object.assign(new Error("Upstream 503"), { status: 503 });
      });
      const stubClient = { models: { generateContent } } as unknown as GeminiClientLike;

      const gemini = new GeminiProvider(
        silentLogger,
        undefined,
        ExamExtractionModel.GEMINI_3_5_FLASH_LITE,
        stubClient,
        {
          retry: { maxRetries: 0 },
          circuitBreaker: { failureThreshold: 2, resetTimeoutMs: 60_000 },
        },
      );

      await expect(gemini.processDocument("text", "exam.pdf")).rejects.toBeInstanceOf(AppError);
      await expect(gemini.processDocument("text", "exam.pdf")).rejects.toBeInstanceOf(AppError);
      await expect(gemini.processDocument("text", "exam.pdf")).rejects.toBeInstanceOf(
        CircuitOpenError,
      );
      expect(generateContent).toHaveBeenCalledTimes(2);
    });

    it("should send inlineData base64 image payload and resilience config in processMultimodalDocument", async () => {
      let capturedRequest: Record<string, unknown> | undefined;

      const stubClient = {
        models: {
          generateContent: mock(async (params: Record<string, unknown>) => {
            capturedRequest = params;
            return {
              usageMetadata: {
                promptTokenCount: 410,
                candidatesTokenCount: 90,
                totalTokenCount: 500,
              },
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          collection_date: "2026-12-15",
                          lab_name: "Binderlex Diagnostics",
                          observations: [
                            {
                              category: "glucose_metabolism",
                              canonical_name: "glucose",
                              raw_name: "Glicose",
                              raw_value: "94",
                              raw_unit: "mg/dL",
                              normalized_value: 94,
                              base_unit: "mg_dl",
                              reference_low: 70,
                              reference_high: 99,
                            },
                          ],
                        }),
                      },
                    ],
                  },
                },
              ],
            };
          }),
        },
      } as unknown as GeminiClientLike;

      const gemini = new GeminiProvider(
        silentLogger,
        undefined,
        ExamExtractionModel.GEMINI_3_5_FLASH_LITE,
        stubClient,
      );

      const imageBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
      const result = await gemini.processMultimodalDocument({
        buffer: imageBytes,
        mimeType: "image/png",
        fileName: "exam-photo.png",
        documentCategory: DocumentCategory.IMAGE,
      });

      const contents = capturedRequest?.contents as Array<{
        role: string;
        parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }>;
      }>;
      expect(contents?.[0]?.role).toBe("user");
      expect(contents?.[0]?.parts[0]?.inlineData).toEqual({
        mimeType: "image/png",
        data: imageBytes.toString("base64"),
      });
      expect(contents?.[0]?.parts[1]?.text).toContain("IMAGE");
      expect(contents?.[0]?.parts[1]?.text).toContain("exam-photo.png");
      expect(contents?.[0]?.parts[1]?.text).not.toContain("Supplementary extracted text");

      const config = capturedRequest?.config as Record<string, unknown> | undefined;
      expect(config?.temperature).toBe(DEFAULT_EXTRACTION_TEMPERATURE);
      expect(config?.seed).toBe(DEFAULT_EXTRACTION_SEED);
      expect(config?.responseMimeType).toBe("application/json");
      expect(result.usage?.total_tokens).toBe(500);
      expect(result.data.observations[0]?.canonical_name).toBe("fasting_glucose");
    });

    it("should append supplementary extracted text for HYBRID_PDF and retry transient errors", async () => {
      let capturedPrompt = "";
      let calls = 0;

      const stubClient = {
        models: {
          generateContent: mock(async (params: Record<string, unknown>) => {
            calls += 1;
            const contents = params.contents as Array<{
              parts: Array<{ text?: string }>;
            }>;
            capturedPrompt = contents[0]?.parts[1]?.text ?? "";
            if (calls === 1) {
              throw Object.assign(new Error("Temporary 503"), { status: 503 });
            }
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          collection_date: "2026-12-15",
                          observations: [],
                        }),
                      },
                    ],
                  },
                },
              ],
            };
          }),
        },
      } as unknown as GeminiClientLike;

      const gemini = new GeminiProvider(
        silentLogger,
        undefined,
        ExamExtractionModel.GEMINI_3_5_FLASH_LITE,
        stubClient,
        {
          retry: {
            maxRetries: 1,
            baseDelayMs: 1,
            maxDelayMs: 10,
            random: () => 1,
            sleep: async () => {},
          },
        },
      );

      const pdfBytes = Buffer.from("%PDF-1.4 hybrid");
      await gemini.processMultimodalDocument({
        buffer: pdfBytes,
        mimeType: "application/pdf",
        fileName: "hybrid-report.pdf",
        extractedText: "Header text from digital layer",
        documentCategory: DocumentCategory.HYBRID_PDF,
      });

      expect(calls).toBe(2);
      expect(capturedPrompt).toContain("HYBRID_PDF");
      expect(capturedPrompt).toContain("Supplementary extracted text");
      expect(capturedPrompt).toContain("Header text from digital layer");
    });
  });

  describe("MockLLMProvider", () => {
    it("should return deterministic structured extraction from processMultimodalDocument", async () => {
      const mockProvider = new MockLLMProvider();
      const result = await mockProvider.processMultimodalDocument({
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        mimeType: "image/png",
        fileName: "scan.png",
        documentCategory: DocumentCategory.IMAGE,
      });

      expect(result.model).toBe("mock-model");
      expect(result.data.lab_name).toContain("IMAGE");
      expect(result.data.lab_name).toContain("scan.png");
      expect(result.data.observations.length).toBeGreaterThan(0);
    });
  });

  describe("OllamaProvider", () => {
    it("should send POST /api/chat with deterministic options, structured format, and map token usage", async () => {
      let capturedUrl = "";
      let capturedBody: Record<string, unknown> = {};

      const mockFetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;

        return new Response(
          JSON.stringify({
            model: "llama3.2",
            message: {
              role: "assistant",
              content: JSON.stringify({
                collection_date: "2026-02-10",
                lab_name: "Local Ollama Lab",
                observations: [
                  {
                    category: "glucose_metabolism",
                    canonical_name: "glucose",
                    raw_name: "Glicose",
                    raw_value: "91",
                    raw_unit: "mg/dL",
                    normalized_value: 91,
                    base_unit: "mg_dl",
                    reference_low: 70,
                    reference_high: 99,
                    loinc_code: null,
                  },
                ],
              }),
            },
            prompt_eval_count: 120,
            eval_count: 80,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const ollama = new OllamaProvider(silentLogger, {
        baseUrl: "http://127.0.0.1:11434/",
        model: "llama3.2",
      });

      const result = await ollama.processDocument("Glicose: 91 mg/dL", "exam.pdf");

      expect(capturedUrl).toBe("http://127.0.0.1:11434/api/chat");
      expect(capturedBody.model).toBe("llama3.2");
      expect(capturedBody.stream).toBe(false);
      expect(capturedBody.format).toBeDefined();
      expect(capturedBody.options).toEqual({
        temperature: DEFAULT_EXTRACTION_TEMPERATURE,
        seed: DEFAULT_EXTRACTION_SEED,
      });

      expect(result.model).toBe("llama3.2");
      expect(result.prompt_version).toBe(EXTRACTION_PROMPT_VERSION);
      expect(result.normalizer_version).toBe(NORMALIZER_VERSION);
      expect(result.usage).toEqual({
        prompt_tokens: 120,
        completion_tokens: 80,
        total_tokens: 200,
      });
      expect(result.data.collection_date).toBe("2026-02-10");
      expect(result.data.lab_name).toBe("Local Ollama Lab");
      expect(result.data.observations).toHaveLength(1);
      expect(result.data.observations[0].canonical_name).toBe("fasting_glucose");
      expect(result.data.observations[0].loinc_code).toBe("1558-6");
    });

    it("should merge array responses into a single LLMResult object", async () => {
      const mockFetch = mock(async () => {
        return new Response(
          JSON.stringify({
            model: "llama3.2",
            message: {
              role: "assistant",
              content: JSON.stringify([
                {
                  collection_date: "2026-03-01",
                  lab_name: "Merged Lab",
                  observations: [
                    {
                      category: "hematology",
                      canonical_name: "hemoglobin",
                      raw_name: "Hemoglobina",
                      raw_value: "14.2",
                    },
                  ],
                },
                {
                  observations: [
                    {
                      category: "lipid_panel",
                      canonical_name: "total_cholesterol",
                      raw_name: "Colesterol Total",
                      raw_value: "175",
                    },
                  ],
                },
              ]),
            },
          }),
          { status: 200 },
        );
      });

      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const ollama = new OllamaProvider(silentLogger);
      const result = await ollama.processDocument("Sample text", "report.pdf");

      expect(result.data.collection_date).toBe("2026-03-01");
      expect(result.data.observations).toHaveLength(2);
    });

    it("should throw AppError (502) on non-OK HTTP response", async () => {
      const mockFetch = mock(async () => new Response("Internal Server Error", { status: 500 }));
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const ollama = new OllamaProvider(silentLogger);
      await expect(ollama.processDocument("Sample text", "report.pdf")).rejects.toBeInstanceOf(
        AppError,
      );
    });

    it("should throw AppError (502) on malformed JSON content", async () => {
      const mockFetch = mock(async () => {
        return new Response(
          JSON.stringify({
            message: { content: "{not-valid-json" },
          }),
          { status: 200 },
        );
      });
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const ollama = new OllamaProvider(silentLogger);
      await expect(ollama.processDocument("Sample text", "report.pdf")).rejects.toThrow(
        "LLM returned malformed JSON.",
      );
    });

    it("should throw AppError (502) when collection_date is missing", async () => {
      const mockFetch = mock(async () => {
        return new Response(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                observations: [],
              }),
            },
          }),
          { status: 200 },
        );
      });
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const ollama = new OllamaProvider(silentLogger);
      await expect(ollama.processDocument("Sample text", "report.pdf")).rejects.toThrow(
        "LLM failed to return a collection_date.",
      );
    });

    it("should strip unit-mismatched /mm³ reference bounds from percentage observations", async () => {
      const mockFetch = mock(async () => {
        return new Response(
          JSON.stringify({
            model: "llama3.2",
            message: {
              content: JSON.stringify({
                collection_date: "2026-11-01",
                observations: [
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
                  {
                    category: "hematology",
                    canonical_name: "lymphocytes",
                    raw_name: "Linfócitos",
                    raw_value: "2173",
                    raw_unit: "/mm³",
                    normalized_value: 2173,
                    base_unit: "unknown",
                    reference_low: 1000,
                    reference_high: 4500,
                  },
                  {
                    category: "glucose_metabolism",
                    canonical_name: "hba1c",
                    raw_name: "HbA1c",
                    raw_value: "5.2",
                    raw_unit: "%",
                    normalized_value: 5.2,
                    base_unit: "percent",
                    reference_low: 4.0,
                    reference_high: 5.6,
                  },
                ],
              }),
            },
          }),
          { status: 200 },
        );
      });
      globalThis.fetch = mockFetch as unknown as typeof fetch;

      const ollama = new OllamaProvider(silentLogger);
      const result = await ollama.processDocument("LEUCOGRAMA ...", "checkup.pdf");

      const eosinophils = result.data.observations.find(
        (o) => o.canonical_name === "eosinophils_percent",
      );
      expect(eosinophils?.reference_low).toBeUndefined();
      expect(eosinophils?.reference_high).toBeUndefined();
      expect(eosinophils?.loinc_code).toBe("713-8");

      const lymphocytes = result.data.observations.find((o) => o.canonical_name === "lymphocytes");
      expect(lymphocytes?.reference_low).toBe(1000);
      expect(lymphocytes?.reference_high).toBe(4500);
      expect(lymphocytes?.base_unit).toBe("per_mm3");

      const hba1c = result.data.observations.find((o) => o.canonical_name === "hba1c");
      expect(hba1c?.reference_low).toBe(4.0);
      expect(hba1c?.reference_high).toBe(5.6);
    });
  });
});
