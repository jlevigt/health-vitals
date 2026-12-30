import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  executeWithResilience,
  isTransientError,
  type ResilienceConfig,
  resolveCircuitBreaker,
} from "../resilience/index.ts";
import type { StorageClient, StorageConfig } from "./interface.ts";

export type S3ClientLike = Pick<S3Client, "send">;

export interface CreateStorageClientOptions {
  resilience?: ResilienceConfig;
  client?: S3ClientLike;
}

/**
 * Create an S3-compatible storage client (works with Minio and Cloudflare R2)
 */
export function createStorageClient(
  config: StorageConfig,
  options?: CreateStorageClientOptions,
): StorageClient {
  const defaultBucket = config.bucket ?? Buckets.UPLOADS;
  const retryOptions = options?.resilience?.retry;
  const circuitBreaker = resolveCircuitBreaker(options?.resilience?.circuitBreaker, {
    name: "s3",
    isFailure: isTransientError,
  });

  let realS3: S3Client | undefined;
  let s3: S3ClientLike;
  if (options?.client) {
    s3 = options.client;
  } else {
    realS3 = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: config.forcePathStyle ?? true, // Required for Minio
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    s3 = realS3;
  }

  const getPresignClient = (): S3Client => {
    if (!realS3) {
      throw new Error("Signed URL generation requires a real S3Client instance");
    }
    return realS3;
  };

  return {
    async uploadFile(
      bucket: string,
      key: string,
      body: Buffer,
      contentType = "application/octet-stream",
    ): Promise<void> {
      await executeWithResilience(
        () =>
          s3.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: key,
              Body: body,
              ContentType: contentType,
            }),
          ),
        { circuitBreaker, retry: retryOptions },
      );
    },

    async getFile(
      bucket: string,
      key: string,
      getOptions?: { abortSignal?: AbortSignal },
    ): Promise<Buffer> {
      const response = await executeWithResilience(
        () =>
          s3.send(
            new GetObjectCommand({
              Bucket: bucket,
              Key: key,
            }),
            getOptions?.abortSignal ? { abortSignal: getOptions.abortSignal } : undefined,
          ),
        {
          circuitBreaker,
          retry: retryOptions,
          signal: getOptions?.abortSignal,
        },
      );

      if (!response.Body) {
        throw new Error(`File not found: ${bucket}/${key}`);
      }

      // Convert stream to buffer
      const chunks: Uint8Array[] = [];
      for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    },

    async deleteFile(bucket: string, key: string): Promise<void> {
      await executeWithResilience(
        () =>
          s3.send(
            new DeleteObjectCommand({
              Bucket: bucket,
              Key: key,
            }),
          ),
        { circuitBreaker, retry: retryOptions },
      );
    },

    async listFiles(bucket: string, prefix?: string): Promise<string[]> {
      const response = await executeWithResilience(
        () =>
          s3.send(
            new ListObjectsV2Command({
              Bucket: bucket,
              Prefix: prefix,
            }),
          ),
        { circuitBreaker, retry: retryOptions },
      );

      return (response.Contents ?? [])
        .map((obj) => obj.Key)
        .filter((key): key is string => key !== undefined);
    },

    async getSignedUploadUrl(
      bucket: string,
      key: string,
      expiresIn = 3600,
      contentType = "application/pdf",
    ): Promise<string> {
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        ChecksumAlgorithm: undefined,
      });
      return getSignedUrl(getPresignClient(), command, { expiresIn });
    },

    async getSignedDownloadUrl(bucket: string, key: string, expiresIn = 3600): Promise<string> {
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      });
      return getSignedUrl(getPresignClient(), command, { expiresIn });
    },

    async checkConnection(): Promise<boolean> {
      try {
        await executeWithResilience(
          () => s3.send(new ListObjectsV2Command({ Bucket: defaultBucket, MaxKeys: 1 })),
          { circuitBreaker, retry: retryOptions },
        );
        return true;
      } catch (_err) {
        return false;
      }
    },
  };
}

/**
 * Bucket names used across the application
 */
export const Buckets = {
  UPLOADS: "lab-reports",
} as const;

export type BucketName = (typeof Buckets)[keyof typeof Buckets];
