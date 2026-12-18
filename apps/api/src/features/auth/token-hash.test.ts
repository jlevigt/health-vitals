import { describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import argon2 from "argon2";
import { hashOpaqueToken, verifyOpaqueToken } from "./token-hash.ts";

describe("token-hash", () => {
  it("computes deterministic 64-character lowercase SHA-256 hex digest and verifies round-trip", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const hash = hashOpaqueToken(token);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashOpaqueToken(token));
    expect(await verifyOpaqueToken(hash, token)).toBe(true);
  });

  it("supports uppercase hex stored SHA-256 hashes", async () => {
    const token = "opaque-token-sample-123";
    const hash = hashOpaqueToken(token).toUpperCase();

    expect(await verifyOpaqueToken(hash, token)).toBe(true);
  });

  it("rejects wrong candidate tokens", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const wrongToken = crypto.randomBytes(32).toString("hex");
    const hash = hashOpaqueToken(token);

    expect(await verifyOpaqueToken(hash, wrongToken)).toBe(false);
    expect(await verifyOpaqueToken(hash, "")).toBe(false);
    expect(await verifyOpaqueToken(hash, `${token}x`)).toBe(false);
  });

  it("returns false safely without throwing RangeError for malformed hashes", async () => {
    const candidate = "some-candidate-token";
    const malformedHashes = [
      "",
      "not-a-hash",
      "abc123",
      "a".repeat(63),
      "a".repeat(65),
      "z".repeat(64), // 64 chars but non-hex
      `${"a".repeat(63)}g`,
      "$argon2id$malformed$notvalid",
    ];

    for (const storedHash of malformedHashes) {
      await expect(verifyOpaqueToken(storedHash, candidate)).resolves.toBe(false);
    }
  });

  it("falls back to argon2.verify for legacy $argon2id$ hashes", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    const legacyHash = await argon2.hash(token);

    expect(legacyHash.startsWith("$argon2")).toBe(true);
    expect(await verifyOpaqueToken(legacyHash, token)).toBe(true);
    expect(await verifyOpaqueToken(legacyHash, "wrong-token")).toBe(false);
  });
});
