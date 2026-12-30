import { describe, expect, it, mock } from "bun:test";
import { CircuitOpenError, defaultSleep } from "../resilience/index.ts";
import { createStorageClient, type S3ClientLike } from "./s3.ts";

const baseConfig = {
  endpoint: "http://localhost:9000",
  region: "us-east-1",
  accessKeyId: "test-key",
  secretAccessKey: "test-secret",
  bucket: "lab-reports",
};

function createBodyStream(data: string): AsyncIterable<Uint8Array> {
  const bytes = Buffer.from(data, "utf8");
  return {
    async *[Symbol.asyncIterator]() {
      yield bytes;
    },
  };
}

describe("S3StorageClient resilience", () => {
  it("retries transient 503 errors on getFile and returns the buffer", async () => {
    const delays: number[] = [];
    let calls = 0;

    const client: S3ClientLike = {
      send: mock(async () => {
        calls += 1;
        if (calls === 1) {
          throw Object.assign(new Error("Slow down"), {
            $metadata: { httpStatusCode: 503 },
          });
        }
        return { Body: createBodyStream("pdf-content") };
      }) as unknown as S3ClientLike["send"],
    };

    const storage = createStorageClient(baseConfig, {
      client,
      resilience: {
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
    });

    const buf = await storage.getFile("lab-reports", "user/file.pdf");
    expect(buf.toString("utf8")).toBe("pdf-content");
    expect(calls).toBe(2);
    expect(delays).toEqual([50]);
  });

  it("never retries 404 or 429 errors on uploadFile", async () => {
    for (const status of [404, 429]) {
      const sleep = mock(async () => {});
      const send = mock(async () => {
        throw Object.assign(new Error(`HTTP ${status}`), {
          $metadata: { httpStatusCode: status },
        });
      });

      const storage = createStorageClient(baseConfig, {
        client: { send } as unknown as S3ClientLike,
        resilience: { retry: { maxRetries: 3, sleep } },
      });

      await expect(
        storage.uploadFile("lab-reports", "user/file.pdf", Buffer.from("data"), "application/pdf"),
      ).rejects.toThrow(`HTTP ${status}`);
      expect(send).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });

  it("propagates AbortSignal to stop retries on getFile", async () => {
    const controller = new AbortController();
    const send = mock(async () => {
      throw Object.assign(new Error("reset"), { code: "ECONNRESET" });
    });

    const storage = createStorageClient(baseConfig, {
      client: { send } as unknown as S3ClientLike,
      resilience: {
        retry: {
          maxRetries: 3,
          baseDelayMs: 5_000,
          maxDelayMs: 5_000,
          random: () => 1,
          sleep: defaultSleep,
        },
      },
    });

    const promise = storage.getFile("lab-reports", "user/file.pdf", {
      abortSignal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("opens circuit breaker after repeated transient failures and fails fast", async () => {
    const send = mock(async () => {
      throw Object.assign(new Error("ServiceUnavailable"), {
        $metadata: { httpStatusCode: 503 },
      });
    });

    const storage = createStorageClient(baseConfig, {
      client: { send } as unknown as S3ClientLike,
      resilience: {
        retry: { maxRetries: 0 },
        circuitBreaker: { failureThreshold: 2, resetTimeoutMs: 60_000 },
      },
    });

    await expect(storage.deleteFile("lab-reports", "a.pdf")).rejects.toThrow("ServiceUnavailable");
    await expect(storage.deleteFile("lab-reports", "b.pdf")).rejects.toThrow("ServiceUnavailable");
    await expect(storage.listFiles("lab-reports")).rejects.toBeInstanceOf(CircuitOpenError);
    expect(await storage.checkConnection()).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
