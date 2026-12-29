import { z } from "zod";

/**
 * Standardized machine-readable API error codes shared across backend and frontend.
 */
export const ErrorCode = {
  // Generic / HTTP
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  INTERNAL_ERROR: "INTERNAL_ERROR",

  // Auth
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  EMAIL_ALREADY_IN_USE: "EMAIL_ALREADY_IN_USE",
  INVALID_OR_EXPIRED_TOKEN: "INVALID_OR_EXPIRED_TOKEN",
  INCORRECT_CURRENT_PASSWORD: "INCORRECT_CURRENT_PASSWORD",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  USER_NOT_FOUND: "USER_NOT_FOUND",

  // Files
  FILE_NOT_FOUND: "FILE_NOT_FOUND",
  INVALID_FILE_TYPE: "INVALID_FILE_TYPE",
  INVALID_FILE_STATE: "INVALID_FILE_STATE",
  STORAGE_QUOTA_EXCEEDED: "STORAGE_QUOTA_EXCEEDED",
  UPLOAD_ENQUEUE_FAILED: "UPLOAD_ENQUEUE_FAILED",

  // Reports
  REPORT_NOT_FOUND: "REPORT_NOT_FOUND",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ErrorCodeSchema = z.nativeEnum(ErrorCode);

export const apiErrorResponseSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const validationErrorIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const validationErrorResponseSchema = z.object({
  code: z.literal(ErrorCode.VALIDATION_ERROR),
  message: z.literal("Validation error"),
  issues: z.array(validationErrorIssueSchema),
});

export type ValidationErrorResponse = z.infer<typeof validationErrorResponseSchema>;
