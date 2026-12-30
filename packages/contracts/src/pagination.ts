import { z } from "zod";

/**
 * Default number of items returned by cursor-paginated list endpoints
 */
export const DEFAULT_PAGE_LIMIT = 50;

/**
 * Maximum number of items allowed per page on cursor-paginated list endpoints
 */
export const MAX_PAGE_LIMIT = 100;

/**
 * Shared optional query parameters for cursor-paginated list endpoints.
 * Keeps limit and cursor optional so existing callers remain backward-compatible.
 */
export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).optional(),
  cursor: z.string().min(1).max(512).optional(),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/**
 * Shared pagination metadata returned alongside list payloads
 */
export const paginationMetaSchema = z.object({
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});

export type PaginationMeta = z.infer<typeof paginationMetaSchema>;

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!BASE64URL_PATTERN.test(input)) {
    return null;
  }
  const remainder = input.length % 4;
  if (remainder === 1) {
    return null;
  }
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = remainder === 0 ? base64 : base64 + "=".repeat(4 - remainder);

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Encodes a cursor payload into an opaque URL-safe base64url string.
 * Uses only Web standard APIs so it works identically across Bun, Node, and browsers.
 */
export function encodeCursor(payload: Record<string, string>): string {
  const json = JSON.stringify(payload);
  return bytesToBase64Url(textEncoder.encode(json));
}

/**
 * Decodes and validates an opaque base64url cursor against a Zod schema.
 * Returns null if the cursor is malformed or fails schema validation.
 */
export function decodeCursor<T extends z.ZodType>(cursor: string, schema: T): z.infer<T> | null {
  const bytes = base64UrlToBytes(cursor);
  if (!bytes) {
    return null;
  }

  let parsedJson: unknown;
  try {
    const decoded = textDecoder.decode(bytes);
    parsedJson = JSON.parse(decoded);
  } catch {
    return null;
  }

  const result = schema.safeParse(parsedJson);
  return result.success ? result.data : null;
}
