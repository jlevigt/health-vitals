import type { VerifyEmailDTO } from "@health-vitals/contracts";
import { ErrorCode } from "@health-vitals/contracts";
import type { Database, Logger } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import { verifyOpaqueToken } from "../token-hash.ts";

interface EmailVerificationRow {
  id: string;
  token_hash: string;
  expires_at: Date | string;
  user_id: string;
  is_active: boolean;
}

export class VerifyEmailService {
  constructor(
    private db: Database,
    private logger: Logger,
  ) {}

  async execute({ email, token }: VerifyEmailDTO) {
    // 1. Find latest verification record outside any transaction
    const query = `
      SELECT ev.id, ev.token_hash, ev.expires_at, u.id as user_id, u.is_active
      FROM email_verifications ev
      JOIN users u ON u.id = ev.user_id
      WHERE LOWER(u.email) = LOWER($1)
      ORDER BY ev.created_at DESC
      LIMIT 1
    `;

    const result = await this.db.query<EmailVerificationRow>(query, [email]);
    const record = result.rows[0];

    if (!record) {
      throw new AppError("Invalid verification request", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    if (record.is_active) {
      return { message: "Email already verified" };
    }

    // 2. Verify expiration
    if (new Date() > new Date(record.expires_at)) {
      throw new AppError("Token expired", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // 3. Verify token hash before acquiring a transaction client
    const valid = await verifyOpaqueToken(record.token_hash, token);
    if (!valid) {
      throw new AppError("Invalid token", 400, ErrorCode.INVALID_OR_EXPIRED_TOKEN);
    }

    // 4. Short atomic transaction to activate user and consume token
    const client = await this.db.connect();

    try {
      await client.query("BEGIN");

      await client.query("UPDATE users SET is_active = true WHERE id = $1", [record.user_id]);
      await client.query("DELETE FROM email_verifications WHERE id = $1", [record.id]);

      await client.query("COMMIT");

      this.logger.info(`Email verified successfully for user: ${record.user_id}`);
      return { message: "Email verified successfully" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
