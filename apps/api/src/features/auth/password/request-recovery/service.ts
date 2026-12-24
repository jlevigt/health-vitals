import crypto from "node:crypto";
import type { PasswordRecoveryRequestDTO } from "@health-vitals/contracts";
import { renderPasswordResetEmail } from "@health-vitals/emails";
import type { Database, Logger, MailProvider } from "@health-vitals/platform";
import { getWebUrlEnv } from "@health-vitals/platform/config/env";
import { hashOpaqueToken } from "../../token-hash.ts";

export class RequestRecoveryService {
  constructor(
    private db: Database,
    private logger: Logger,
    private mailProvider: MailProvider,
  ) {}

  async execute({ email }: PasswordRecoveryRequestDTO): Promise<void> {
    const result = await this.db.query(
      "SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND is_active = true",
      [email],
    );

    const user = result.rows[0];

    // Security best practice: don't reveal if user exists
    if (!user) {
      this.logger.info(`Password recovery requested for non-existent or inactive email: ${email}`);
      return;
    }

    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashOpaqueToken(token);
    const expiresAt = new Date(Date.now() + 1 * 60 * 60 * 1000); // 1 hour

    await this.db.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt],
    );

    const webUrl = getWebUrlEnv();
    const resetLink = `${webUrl}/reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
    const renderedEmail = await renderPasswordResetEmail({
      resetUrl: resetLink,
      locale: "pt-BR",
      expiresInHours: 1,
    });

    await this.mailProvider.sendMail(
      email,
      renderedEmail.subject,
      renderedEmail.html,
      renderedEmail.text,
    );

    this.logger.info(`Password recovery email sent to: ${email}`);
  }
}
