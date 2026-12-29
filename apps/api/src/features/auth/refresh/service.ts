import crypto from "node:crypto";
import type { RefreshDTO } from "@health-vitals/contracts";
import { ErrorCode } from "@health-vitals/contracts";
import type { Database, Logger } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import { getJwtSecretEnv } from "@health-vitals/platform/config/env";
import jwt from "jsonwebtoken";
import { hashOpaqueToken, verifyOpaqueToken } from "../token-hash.ts";

interface SessionWithUserRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  email: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class RefreshTokenService {
  constructor(
    private db: Database,
    private logger: Logger,
  ) {}

  async execute({ refreshToken }: RefreshDTO) {
    const jwtSecret = getJwtSecretEnv();
    if (!jwtSecret) {
      throw new AppError("Internal server error: JWT Key not found", 500, ErrorCode.INTERNAL_ERROR);
    }

    const parts = refreshToken.split(".");
    if (parts.length !== 2) {
      throw new AppError("Invalid token format", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    const [sessionId, secret] = parts;
    if (!sessionId || !secret || !UUID_REGEX.test(sessionId)) {
      throw new AppError("Invalid token format", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    const query = `
      SELECT s.*, u.email, u.id as user_id
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.revoked_at IS NULL
    `;

    const result = await this.db.query<SessionWithUserRow>(query, [sessionId]);
    const session = result.rows[0];

    if (!session) {
      throw new AppError("Invalid or expired session", 401, ErrorCode.SESSION_EXPIRED);
    }

    // Validate expiration
    if (new Date() > new Date(session.expires_at)) {
      throw new AppError("Session expired", 401, ErrorCode.SESSION_EXPIRED);
    }

    // Validate hash outside any transaction
    const isValid = await verifyOpaqueToken(session.token_hash, secret);
    if (!isValid) {
      // Token invalid for this session - possible theft; persist revocation outside any txn
      await this.db.query("UPDATE sessions SET revoked_at = NOW() WHERE id = $1", [sessionId]);
      this.logger.warn(`Possible session theft detected. Session ${sessionId} revoked.`);
      throw new AppError("Invalid token", 401, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // ROTATION: Generate new pair
    const newSecret = crypto.randomBytes(32).toString("hex");
    const newHash = hashOpaqueToken(newSecret);
    const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // Renew 7 days

    // Atomic compare-and-swap rotation
    const updateResult = await this.db.query<{ id: string }>(
      `UPDATE sessions
       SET token_hash = $1, expires_at = $2
       WHERE id = $3 AND token_hash = $4 AND revoked_at IS NULL
       RETURNING id`,
      [newHash, newExpiresAt, sessionId, session.token_hash],
    );

    if (updateResult.rowCount === 0) {
      await this.db.query("UPDATE sessions SET revoked_at = NOW() WHERE id = $1", [sessionId]);
      this.logger.warn(`Concurrent refresh replay detected. Session ${sessionId} revoked.`);
      throw new AppError("Invalid token", 401, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // Generate new JWT
    const newAccessToken = jwt.sign({}, jwtSecret, {
      subject: session.user_id,
      expiresIn: "15m",
    });

    return {
      accessToken: newAccessToken,
      refreshToken: `${sessionId}.${newSecret}`,
    };
  }
}
