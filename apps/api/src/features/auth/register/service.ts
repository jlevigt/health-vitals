import crypto from "node:crypto";
import type { CreateUserDTO } from "@health-vitals/contracts";
import { ErrorCode } from "@health-vitals/contracts";
import { renderVerifyEmail } from "@health-vitals/emails";
import type { Database, Logger, MailProvider } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import { getWebUrlEnv } from "@health-vitals/platform/config/env";
import argon2 from "argon2";
import { hashOpaqueToken } from "../token-hash.ts";

interface CreatedUserRow {
  id: string;
  email: string;
}

function isPgUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

export class CreateUserService {
  constructor(
    private db: Database,
    private logger: Logger,
    private mailProvider: MailProvider,
  ) {}

  async execute(data: CreateUserDTO) {
    // 1. Pre-check duplicate email before running expensive Argon2id hashing (aligned with users_email_lower_idx)
    const exists = await this.db.query<{ id: string }>(
      "SELECT id FROM users WHERE LOWER(email) = LOWER($1)",
      [data.email],
    );

    if (exists.rows.length > 0) {
      this.logger.error(`Duplicate registration attempt: ${data.email}`);
      throw new AppError("User already exists", 400, ErrorCode.EMAIL_ALREADY_IN_USE);
    }

    // 2. Hash password, generate verification token, and render email outside DB transaction
    const passwordHash = await argon2.hash(data.password);
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashOpaqueToken(token);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // Expires in 24h

    const webUrl = getWebUrlEnv();
    const verificationLink = `${webUrl}/verify-email?token=${encodeURIComponent(token)}&email=${encodeURIComponent(data.email)}`;
    const renderedEmail = await renderVerifyEmail({
      verificationUrl: verificationLink,
      locale: "pt-BR",
      expiresInHours: 24,
    });

    // 3. Persist user and verification token in a short atomic transaction
    const client = await this.db.connect();
    let user: CreatedUserRow;

    try {
      await client.query("BEGIN");

      const userQuery = `
        INSERT INTO users (email, password_hash)
        VALUES ($1, $2)
        RETURNING id, email
      `;

      const userResult = await client.query<CreatedUserRow>(userQuery, [data.email, passwordHash]);
      const createdUser = userResult.rows[0];
      if (!createdUser) {
        throw new AppError("Failed to create user", 500, ErrorCode.INTERNAL_ERROR);
      }
      user = createdUser;

      const verificationQuery = `
        INSERT INTO email_verifications (user_id, token_hash, expires_at)
        VALUES ($1, $2, $3)
      `;

      await client.query(verificationQuery, [user.id, tokenHash, expiresAt]);

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (isPgUniqueViolation(error)) {
        this.logger.error(`Duplicate registration attempt: ${data.email}`);
        throw new AppError("User already exists", 400, ErrorCode.EMAIL_ALREADY_IN_USE);
      }
      throw error;
    } finally {
      client.release();
    }

    // 4. Send verification email after COMMIT and client.release()
    try {
      await this.mailProvider.sendMail(
        data.email,
        renderedEmail.subject,
        renderedEmail.html,
        renderedEmail.text,
      );
    } catch (mailError) {
      try {
        await this.db.query("DELETE FROM users WHERE id = $1 AND is_active = false", [user.id]);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to clean up inactive user ${user.id} after mail failure: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw mailError;
    }

    this.logger.info(`User created and email sent: ${user.id}`);
    return user;
  }
}
