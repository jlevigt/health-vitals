import type { PasswordResetDTO } from "@health-vitals/contracts";
import { ErrorCode } from "@health-vitals/contracts";
import type { Database, Logger } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import argon2 from "argon2";
import { verifyOpaqueToken } from "../../token-hash.ts";

interface PasswordResetRow {
  id: string;
  token_hash: string;
  expires_at: Date | string;
  user_id: string;
}

export class ResetPasswordService {
  constructor(
    private db: Database,
    private logger: Logger,
  ) {}

  async execute({ email, token, newPassword }: PasswordResetDTO): Promise<void> {
    // 1. Find the latest unused reset token outside any transaction
    const query = `
      SELECT pr.id, pr.token_hash, pr.expires_at, u.id as user_id
      FROM password_resets pr
      JOIN users u ON u.id = pr.user_id
      WHERE LOWER(u.email) = LOWER($1) AND pr.used_at IS NULL
      ORDER BY pr.created_at DESC
      LIMIT 1
    `;

    const result = await this.db.query<PasswordResetRow>(query, [email]);
    const record = result.rows[0];

    if (!record) {
      throw new AppError("Invalid or expired reset link", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // 2. Check expiration
    if (new Date() > new Date(record.expires_at)) {
      throw new AppError("Reset link expired", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // 3. Verify token hash before acquiring a transaction client
    const isValid = await verifyOpaqueToken(record.token_hash, token);
    if (!isValid) {
      throw new AppError("Invalid or expired reset link", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // 4. Hash new password before acquiring a transaction client
    const newPasswordHash = await argon2.hash(newPassword);

    // 5. Run short atomic transaction: claim single-use token, update password, revoke sessions
    const client = await this.db.connect();

    try {
      await client.query("BEGIN");

      const claimResult = await client.query<{ id: string }>(
        "UPDATE password_resets SET used_at = NOW() WHERE id = $1 AND used_at IS NULL RETURNING id",
        [record.id],
      );

      if (claimResult.rowCount === 0) {
        throw new AppError(
          "Invalid or expired reset link",
          400,
          ErrorCode.INVALID_OR_EXPIRED_TOKEN,
        );
      }

      await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
        newPasswordHash,
        record.user_id,
      ]);

      await client.query(
        "UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
        [record.user_id],
      );

      await client.query("COMMIT");
      this.logger.info(`Password reset successfully for user: ${record.user_id}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
