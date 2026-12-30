import { Resend } from "resend";
import type { Logger } from "../logger/interface.ts";
import {
  type CircuitBreaker,
  executeWithResilience,
  isTransientError,
  type ResilienceConfig,
  type RetryOptions,
  resolveCircuitBreaker,
} from "../resilience/index.ts";
import type { MailProvider } from "./interface.ts";

class ResendApiError extends Error {
  public readonly statusCode?: number;

  constructor(message: string, statusCode?: number | null) {
    super(`Resend error: ${message}`);
    this.name = "ResendApiError";
    this.statusCode = typeof statusCode === "number" ? statusCode : undefined;
  }
}

/**
 * Resend provider for production email sending.
 */
export class ResendProvider implements MailProvider {
  private resend: Resend;
  private readonly circuitBreaker: CircuitBreaker;
  private readonly retryOptions?: Omit<RetryOptions, "signal">;

  constructor(
    private logger: Logger,
    apiKey: string,
    private fromAddress = "HealthVitals <noreply@binderlex.com>",
    resilience?: ResilienceConfig,
  ) {
    this.resend = new Resend(apiKey);
    this.retryOptions = resilience?.retry;
    this.circuitBreaker = resolveCircuitBreaker(resilience?.circuitBreaker, {
      name: "resend",
      isFailure: isTransientError,
    });
    this.logger.info("Resend mail provider initialized");
  }

  async sendMail(to: string, subject: string, body: string, text?: string): Promise<void> {
    try {
      const data = await executeWithResilience(
        async () => {
          const response = await this.resend.emails.send({
            from: this.fromAddress,
            to,
            subject,
            html: body,
            ...(text ? { text } : {}),
          });

          if (response.error) {
            throw new ResendApiError(response.error.message, response.error.statusCode);
          }

          return response.data;
        },
        {
          circuitBreaker: this.circuitBreaker,
          retry: this.retryOptions,
        },
      );

      this.logger.info(`Email sent to ${to} via Resend. ID: ${data?.id}`);
    } catch (err: unknown) {
      if (err instanceof ResendApiError) {
        const message = err.message.replace(/^Resend error: /, "");
        this.logger.error(`Failed to send email to ${to}: ${message}`);
      } else {
        this.logger.error(`Unexpected error sending email: ${err}`);
      }
      throw err;
    }
  }
}
