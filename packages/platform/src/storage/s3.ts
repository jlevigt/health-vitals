import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageClient, StorageConfig } from "./interface.ts";

/**
 * Create an S3-compatible storage client (works with Minio and Cloudflare R2)
 */
export function createStorageClient(config: StorageConfig): StorageClient {
  const defaultBucket = config.bucket ?? Buckets.UPLOADS;

  const s3 = new S3Client({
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

  return {
    async uploadFile(
      bucket: string,
      key: string,
      body: Buffer,
      contentType = "application/octet-stream",
    ): Promise<void> {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },

    async getFile(
      bucket: string,
      key: string,
      options?: { abortSignal?: AbortSignal },
    ): Promise<Buffer> {
      const response = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
        options?.abortSignal ? { abortSignal: options.abortSignal } : undefined,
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
      await s3.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      );
    },

    async listFiles(bucket: string, prefix?: string): Promise<string[]> {
      const response = await s3.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
        }),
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
      return getSignedUrl(s3, command, { expiresIn });
    },

    async getSignedDownloadUrl(bucket: string, key: string, expiresIn = 3600): Promise<string> {
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      });
      return getSignedUrl(s3, command, { expiresIn });
    },

    async checkConnection(): Promise<boolean> {
      try {
        await s3.send(new ListObjectsV2Command({ Bucket: defaultBucket, MaxKeys: 1 }));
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
