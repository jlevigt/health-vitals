import nodemailer from "nodemailer";
import type { Logger } from "../logger/interface.ts";
import type { MailProvider } from "./interface.ts";

export interface NodeMailerSmtpConfig {
  host?: string;
  port?: number;
  user?: string;
  pass?: string;
}

/**
 * NodeMailer provider supporting either a configured local/custom SMTP server
 * (when `smtpConfig.host` is provided, e.g., Mailpit on 127.0.0.1:1025) or
 * automatic Ethereal Email test accounts when no custom SMTP host is set.
 */
export class NodeMailerProvider implements MailProvider {
  private transporter: nodemailer.Transporter;
  private testAccount: nodemailer.TestAccount | null = null;
  private readonly usesCustomSmtp: boolean;

  constructor(
    private logger: Logger,
    private fromAddress = "HealthVitals <noreply@binderlex.com>",
    smtpConfig?: NodeMailerSmtpConfig,
  ) {
    if (smtpConfig?.host) {
      const port = smtpConfig.port ?? 1025;
      this.usesCustomSmtp = true;
      this.transporter = nodemailer.createTransport({
        host: smtpConfig.host,
        port,
        secure: port === 465,
        ...(smtpConfig.user && smtpConfig.pass
          ? { auth: { user: smtpConfig.user, pass: smtpConfig.pass } }
          : {}),
      });
      this.logger.info(`Mail provider initialized with custom SMTP (${smtpConfig.host}:${port})`);
    } else {
      this.usesCustomSmtp = false;
      // Initialize transporter without auth - Ethereal account is set up on first send
      this.transporter = nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
      });

      this.logger.info("Mail provider initialized for local testing (Ethereal Email)");
    }
  }

  /**
   * Ensures an Ethereal test account is created and transporter is configured with auth.
   */
  private async ensureTestAccount(): Promise<void> {
    if (this.usesCustomSmtp || this.testAccount) {
      return;
    }

    this.logger.info("Creating Ethereal test account...");
    this.testAccount = await nodemailer.createTestAccount();

    // Update transporter with test account credentials
    this.transporter = nodemailer.createTransport({
      host: "smtp.ethereal.email",
      port: 587,
      secure: false,
      auth: {
        user: this.testAccount.user,
        pass: this.testAccount.pass,
      },
    });

    this.logger.info(`Ethereal test account created: ${this.testAccount.user}`);
  }

  async sendMail(to: string, subject: string, body: string, text?: string): Promise<void> {
    try {
      // Ensure Ethereal test account exists when using default fallback
      await this.ensureTestAccount();

      const info = await this.transporter.sendMail({
        from: this.fromAddress,
        to,
        subject,
        html: body,
        ...(text ? { text } : {}),
      });

      this.logger.info(`Email sent successfully to ${to}`);
      this.logger.info(`Message ID: ${info.messageId}`);

      if (!this.usesCustomSmtp) {
        const previewUrl = nodemailer.getTestMessageUrl(info);
        if (previewUrl) {
          this.logger.info(`Preview email at: ${previewUrl}`);
        } else {
          this.logger.warn("Preview URL not available. Check Ethereal Email inbox manually.");
        }
      }
    } catch (error: unknown) {
      this.logger.error(`Error sending email to ${to}: ${error}`);
      throw error;
    }
  }
}
