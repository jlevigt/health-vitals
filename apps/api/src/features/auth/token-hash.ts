import crypto from "node:crypto";
import argon2 from "argon2";

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Computes a deterministic SHA-256 hex digest for high-entropy opaque tokens
 * (refresh tokens, email verification tokens, password reset tokens).
 */
export function hashOpaqueToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Verifies an opaque token against a stored hash.
 * Supports legacy `$argon2*` hashes for zero-downtime migration while using
 * constant-time SHA-256 comparison for newly issued tokens.
 */
export async function verifyOpaqueToken(
  storedHash: string,
  candidateToken: string,
): Promise<boolean> {
  if (!storedHash) {
    return false;
  }

  if (storedHash.startsWith("$argon2")) {
    try {
      return await argon2.verify(storedHash, candidateToken);
    } catch {
      return false;
    }
  }

  if (!SHA256_HEX_REGEX.test(storedHash)) {
    return false;
  }

  const candidateHash = hashOpaqueToken(candidateToken);
  const storedBytes = Buffer.from(storedHash.toLowerCase(), "utf8");
  const candidateBytes = Buffer.from(candidateHash, "utf8");

  if (storedBytes.length !== candidateBytes.length) {
    return false;
  }

  return crypto.timingSafeEqual(storedBytes, candidateBytes);
}
