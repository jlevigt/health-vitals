import type { ErrorCode } from "@health-vitals/contracts";

/**
 * Base application error that extends native Error
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code?: ErrorCode;

  constructor(message: string, statusCode = 400, code?: ErrorCode) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Resource not found error (404)
 */
export class NotFoundError extends AppError {
  constructor(message = "Resource not found", code?: ErrorCode) {
    super(message, 404, code);
  }
}

/**
 * Validation error for invalid input (400)
 */
export class ValidationError extends AppError {
  public readonly errors?: Record<string, string[]>;

  constructor(message = "Validation failed", errors?: Record<string, string[]>, code?: ErrorCode) {
    super(message, 400, code);
    this.errors = errors;
  }
}

/**
 * Authentication error (401)
 */
export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized", code?: ErrorCode) {
    super(message, 401, code);
  }
}

/**
 * Authorization error (403)
 */
export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code?: ErrorCode) {
    super(message, 403, code);
  }
}

/**
 * Conflict error (409)
 */
export class ConflictError extends AppError {
  constructor(message = "Conflict", code?: ErrorCode) {
    super(message, 409, code);
  }
}
