import { describe, expect, it, mock } from "bun:test";
import {
  DocumentCategory,
  type FileProcessJobPayload,
  FileStatus,
  LLMProviderType,
} from "@health-vitals/contracts";
import type {
  ConsumeMessage,
  Database,
  LLMProvider,
  Logger,
  QueueChannel,
  QueueConnection,
  StorageClient,
} from "@health-vitals/platform";
import {
  buildSyntheticPngBuffer,
  UNSUPPORTED_TEXT_BUFFER,
} from "../../../../../tests/fixtures/images/index.ts";
import {
  buildHybridLabReportPdf,
  buildScannedImageOnlyPdf,
  buildStandardLabReportPdf,
} from "../../../../../tests/fixtures/pdfs/index.ts";
import { startWorkerRuntime } from "../../runtime.ts";
import {
  UNSUPPORTED_FILE_FORMAT_ERROR_CODE,
  UnsupportedFileFormatError,
} from "./document-taxonomy.ts";
import { processFileJob } from "./handler.ts";
import { VISION_UNSUPPORTED_ERROR_CODE, VisionUnsupportedError } from "./llm-processor.ts";

interface CapturedLog {
  bindings: Record<string, unknown>;
  msg: string;
  data?: Record<string, unknown>;
}

function createRecordingLogger(
  bindings: Record<string, unknown> = {},
  out: CapturedLog[] = [],
  childCalls: Array<Record<string, unknown>> = [],
) {
  const logger: Logger = {
    info: (msg, data) => {
      out.push({ bindings, msg, data });
    },
    warn: (msg, data) => {
      out.push({ bindings, msg, data });
    },
    error: (msg, data) => {
      out.push({ bindings, msg, data });
    },
    debug: (msg, data) => {
      out.push({ bindings, msg, data });
    },
    child: (extra) => {
      childCalls.push(extra);
      return createRecordingLogger({ ...bindings, ...extra }, out, childCalls).logger;
    },
  };
  return { logger, logs: out, childCalls };
}

function createDbMock(fileStatus: FileStatus = FileStatus.PROCESSING) {
  const client = {
    query: mock(async (sql: string) => {
      if (sql.includes("SELECT id, status, original_filename")) {
        return {
          rows: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              status: fileStatus,
              original_filename: "lab.pdf",
              processing_lease_expires_at: new Date(Date.now() + 60_000),
              processing_attempts: 0,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    }),
    release: mock(() => {}),
  };

  return {
    connect: mock(async () => client),
    query: mock(async () => ({ rows: [], rowCount: 1 })),
  } as unknown as Database;
}

describe("ai-extraction correlationId propagation", () => {
  const baseV1Payload: FileProcessJobPayload = {
    file_id: "11111111-1111-4111-8111-111111111111",
    object_key: "22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111.pdf",
    user_id: "22222222-2222-4222-8222-222222222222",
    enqueued_at: "2026-12-29T12:00:00.000Z",
  };

  it("binds correlationId on processFileJob logs when present on payload", async () => {
    const { logger, logs, childCalls } = createRecordingLogger();

    await processFileJob(
      { ...baseV1Payload, correlation_id: "corr-req-123" },
      {
        db: createDbMock(FileStatus.PROCESSING),
        storage: {} as StorageClient,
        logger,
        llmProvider: {} as LLMProvider,
      },
    );

    expect(childCalls).toEqual([{ correlationId: "corr-req-123" }]);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0]?.bindings).toEqual({ correlationId: "corr-req-123" });
    expect(logs[0]?.data?.fileId).toBe(baseV1Payload.file_id);
  });

  it("binds attemptId alongside correlationId once a lease is acquired", async () => {
    const { logger, logs, childCalls } = createRecordingLogger();

    await expect(
      processFileJob(
        { ...baseV1Payload, correlation_id: "corr-req-456" },
        {
          db: createDbMock(FileStatus.QUEUED),
          storage: {
            getFile: mock(async () => Buffer.from("%PDF-1.4 short")),
          } as unknown as StorageClient,
          logger,
          llmProvider: {} as LLMProvider,
        },
      ),
    ).rejects.toThrow();

    const acquiredLog = logs.find((entry) => entry.msg === "File locked and lease acquired");
    const attemptId = acquiredLog?.data?.attemptId as string;
    expect(typeof attemptId).toBe("string");
    expect(childCalls).toEqual([{ correlationId: "corr-req-456" }, { attemptId }]);
    expect(acquiredLog?.bindings).toEqual({ correlationId: "corr-req-456" });
    expect(acquiredLog?.data?.fileId).toBe(baseV1Payload.file_id);

    const downloadedLog = logs.find((entry) => entry.msg === "File downloaded from storage");
    expect(downloadedLog?.bindings).toEqual({
      correlationId: "corr-req-456",
      attemptId,
    });
    expect(downloadedLog?.data?.fileId).toBe(baseV1Payload.file_id);
  });

  it("falls back cleanly for v1 payloads missing correlation_id", async () => {
    const { logger, logs, childCalls } = createRecordingLogger();

    await processFileJob(baseV1Payload, {
      db: createDbMock(FileStatus.PROCESSING),
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
    });

    expect(childCalls).toEqual([]);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0]?.bindings).toEqual({});
    expect(logs[0]?.data?.fileId).toBe(baseV1Payload.file_id);
  });

  it("WorkerRuntime binds correlationId for v2 messages and skips binding for v1 messages", async () => {
    let consumerCallback: ((msg: ConsumeMessage | null) => void) | null = null;
    const deliver = (msg: ConsumeMessage) => {
      consumerCallback?.(msg);
    };
    const channel: QueueChannel = {
      assertQueue: mock(async () => {}),
      sendToQueue: mock(() => true),
      consume: mock(async (_queue, cb) => {
        consumerCallback = cb;
        return { consumerTag: "tag-corr-1" };
      }),
      cancel: mock(async () => {}),
      ack: mock(() => {}),
      nack: mock(() => {}),
      prefetch: mock(async () => {}),
      checkConnection: mock(async () => true),
      close: mock(async () => {}),
    };
    const queue: QueueConnection = {
      channel,
      onClose: () => {},
      close: mock(async () => {}),
    };

    const { logger, logs, childCalls } = createRecordingLogger();
    const receivedLoggerBindings: Array<Record<string, unknown>> = [];

    const runtime = await startWorkerRuntime({
      db: {} as Database,
      queue,
      storage: {} as StorageClient,
      logger,
      llmProvider: {} as LLMProvider,
      uploadsBucket: "lab-reports",
      processJob: async (_payload, ctx) => {
        ctx.logger.info("inside custom job");
      },
      runRecovery: async () => {},
      onShutdownResources: async () => {},
      onExit: mock(() => {}),
      recoveryIntervalMs: 0,
    });

    // Deliver v2 message with correlation_id
    deliver({
      content: Buffer.from(JSON.stringify({ ...baseV1Payload, correlation_id: "http-req-777" })),
    } as ConsumeMessage);
    await new Promise((resolve) => setTimeout(resolve, 15));

    // Deliver v1 message without correlation_id
    deliver({
      content: Buffer.from(JSON.stringify(baseV1Payload)),
    } as ConsumeMessage);
    await new Promise((resolve) => setTimeout(resolve, 15));

    for (const entry of logs) {
      if (entry.msg === "inside custom job") {
        receivedLoggerBindings.push(entry.bindings);
      }
    }

    expect(childCalls).toEqual([{ correlationId: "http-req-777" }]);
    expect(receivedLoggerBindings).toEqual([{ correlationId: "http-req-777" }, {}]);

    const processingLogs = logs.filter((entry) => entry.msg === "Processing job");
    expect(processingLogs[0]?.bindings).toEqual({ correlationId: "http-req-777" });
    expect(processingLogs[1]?.bindings).toEqual({});

    await runtime.shutdown("SIGTERM");
  });
});

describe("ai-extraction document taxonomy & multimodal routing", () => {
  const basePayload: FileProcessJobPayload = {
    file_id: "11111111-1111-4111-8111-111111111111",
    object_key: "22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111.png",
    user_id: "22222222-2222-4222-8222-222222222222",
    enqueued_at: "2026-12-30T00:00:00.000Z",
  };

  function createFullDbMock() {
    const dbQueries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: mock(async (sql: string, params?: unknown[]) => {
        dbQueries.push({ sql, params });
        if (sql.includes("SELECT id, status, original_filename")) {
          return {
            rows: [
              {
                id: basePayload.file_id,
                status: FileStatus.QUEUED,
                original_filename: "lab-exam",
                processing_lease_expires_at: null,
                processing_attempts: 0,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("RETURNING id")) {
          return { rows: [{ id: "99999999-9999-4999-8999-999999999999" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: mock(() => {}),
    };

    const db = {
      connect: mock(async () => client),
      query: mock(async (sql: string, params?: unknown[]) => {
        dbQueries.push({ sql, params });
        if (sql.includes("INSERT INTO llm_requests")) {
          return { rows: [{ id: "88888888-8888-4888-8888-888888888888" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    } as unknown as Database;

    return { db, dbQueries };
  }

  function createSpyProvider(withVision = true) {
    const processDocument = mock(async () => ({
      model: "spy-model",
      prompt_version: "v1",
      normalizer_version: "v1",
      data: { collection_date: "2026-12-15", lab_name: "Binderlex", observations: [] },
    }));
    const processMultimodalDocument = mock(async () => ({
      model: "spy-vision-model",
      prompt_version: "v1",
      normalizer_version: "v1",
      data: { collection_date: "2026-12-15", lab_name: "Binderlex Vision", observations: [] },
    }));
    const provider: LLMProvider = {
      provider: LLMProviderType.MOCK,
      model: "spy-model",
      getQuota: () => null,
      processDocument,
      ...(withVision ? { processMultimodalDocument } : {}),
    };
    return { provider, processDocument, processMultimodalDocument };
  }

  it("routes DIGITAL_PDF to fast text processDocument and records documentCategory in logs", async () => {
    const { db } = createFullDbMock();
    const { provider, processDocument, processMultimodalDocument } = createSpyProvider(true);
    const { logger, logs } = createRecordingLogger();

    await processFileJob(basePayload, {
      db,
      storage: {
        getFile: mock(async () => buildStandardLabReportPdf()),
      } as unknown as StorageClient,
      logger,
      llmProvider: provider,
    });

    expect(processDocument).toHaveBeenCalledTimes(1);
    expect(processMultimodalDocument).not.toHaveBeenCalled();

    const classified = logs.find((entry) => entry.msg === "Document classified for extraction");
    expect(classified?.data?.documentCategory).toBe(DocumentCategory.DIGITAL_PDF);
    expect(classified?.data?.mimeType).toBe("application/pdf");

    const completed = logs.find((entry) => entry.msg === "File processing completed successfully");
    expect(completed?.data?.documentCategory).toBe(DocumentCategory.DIGITAL_PDF);
  });

  it("routes PNG IMAGE directly to processMultimodalDocument without PDF parsing", async () => {
    const { db } = createFullDbMock();
    const { provider, processDocument, processMultimodalDocument } = createSpyProvider(true);
    const { logger, logs } = createRecordingLogger();
    const pngBuffer = buildSyntheticPngBuffer();

    await processFileJob(basePayload, {
      db,
      storage: { getFile: mock(async () => pngBuffer) } as unknown as StorageClient,
      logger,
      llmProvider: provider,
    });

    expect(processDocument).not.toHaveBeenCalled();
    expect(processMultimodalDocument).toHaveBeenCalledTimes(1);
    expect(processMultimodalDocument).toHaveBeenCalledWith({
      buffer: pngBuffer,
      mimeType: "image/png",
      fileName: "lab-exam",
      extractedText: undefined,
      documentCategory: DocumentCategory.IMAGE,
    });

    const classified = logs.find((entry) => entry.msg === "Document classified for extraction");
    expect(classified?.data?.documentCategory).toBe(DocumentCategory.IMAGE);
  });

  it("routes SCANNED_PDF to processMultimodalDocument instead of failing EMPTY_TEXT", async () => {
    const { db } = createFullDbMock();
    const { provider, processDocument, processMultimodalDocument } = createSpyProvider(true);
    const { logger, logs } = createRecordingLogger();
    const scannedPdf = buildScannedImageOnlyPdf();

    await processFileJob(basePayload, {
      db,
      storage: { getFile: mock(async () => scannedPdf) } as unknown as StorageClient,
      logger,
      llmProvider: provider,
    });

    expect(processDocument).not.toHaveBeenCalled();
    expect(processMultimodalDocument).toHaveBeenCalledTimes(1);
    expect(processMultimodalDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        mimeType: "application/pdf",
        documentCategory: DocumentCategory.SCANNED_PDF,
      }),
    );

    const classified = logs.find((entry) => entry.msg === "Document classified for extraction");
    expect(classified?.data?.documentCategory).toBe(DocumentCategory.SCANNED_PDF);
  });

  it("routes HYBRID_PDF to processMultimodalDocument with supplementary extracted text", async () => {
    const { db } = createFullDbMock();
    const { provider, processDocument, processMultimodalDocument } = createSpyProvider(true);
    const { logger, logs } = createRecordingLogger();
    const hybridPdf = buildHybridLabReportPdf();

    await processFileJob(basePayload, {
      db,
      storage: { getFile: mock(async () => hybridPdf) } as unknown as StorageClient,
      logger,
      llmProvider: provider,
    });

    expect(processDocument).not.toHaveBeenCalled();
    expect(processMultimodalDocument).toHaveBeenCalledTimes(1);
    const callArg = (processMultimodalDocument.mock.calls as unknown[][])[0]?.[0] as {
      documentCategory: DocumentCategory;
      extractedText?: string;
    };
    expect(callArg.documentCategory).toBe(DocumentCategory.HYBRID_PDF);
    expect(callArg.extractedText).toContain("BINDERLEX");

    const classified = logs.find((entry) => entry.msg === "Document classified for extraction");
    expect(classified?.data?.documentCategory).toBe(DocumentCategory.HYBRID_PDF);
  });

  it("fails terminally with UNSUPPORTED_FILE_FORMAT for invalid magic bytes", async () => {
    const { db, dbQueries } = createFullDbMock();
    const { provider, processDocument, processMultimodalDocument } = createSpyProvider(true);
    const { logger } = createRecordingLogger();

    await expect(
      processFileJob(basePayload, {
        db,
        storage: { getFile: mock(async () => UNSUPPORTED_TEXT_BUFFER) } as unknown as StorageClient,
        logger,
        llmProvider: provider,
      }),
    ).rejects.toBeInstanceOf(UnsupportedFileFormatError);

    expect(processDocument).not.toHaveBeenCalled();
    expect(processMultimodalDocument).not.toHaveBeenCalled();

    const terminalUpdate = dbQueries.find(
      (q) =>
        q.sql.includes("UPDATE files") &&
        q.params?.[0] === FileStatus.FAILED_TERMINAL &&
        q.params?.[1] === UNSUPPORTED_FILE_FORMAT_ERROR_CODE,
    );
    expect(terminalUpdate).toBeDefined();
  });

  it("fails terminally with VISION_UNSUPPORTED when provider lacks multimodal support for an image", async () => {
    const { db, dbQueries } = createFullDbMock();
    const { provider, processDocument } = createSpyProvider(false);
    const { logger } = createRecordingLogger();

    await expect(
      processFileJob(basePayload, {
        db,
        storage: {
          getFile: mock(async () => buildSyntheticPngBuffer()),
        } as unknown as StorageClient,
        logger,
        llmProvider: provider,
      }),
    ).rejects.toBeInstanceOf(VisionUnsupportedError);

    expect(processDocument).not.toHaveBeenCalled();

    const terminalUpdate = dbQueries.find(
      (q) =>
        q.sql.includes("UPDATE files") &&
        q.params?.[0] === FileStatus.FAILED_TERMINAL &&
        q.params?.[1] === VISION_UNSUPPORTED_ERROR_CODE,
    );
    expect(terminalUpdate).toBeDefined();
  });
});
