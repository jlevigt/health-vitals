import { ErrorCode } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export function deriveErrorCodeFromStatus(statusCode: number): ErrorCode {
  switch (statusCode) {
    case 400:
    case 422:
      return ErrorCode.VALIDATION_ERROR;
    case 401:
      return ErrorCode.UNAUTHORIZED;
    case 403:
      return ErrorCode.FORBIDDEN;
    case 404:
      return ErrorCode.NOT_FOUND;
    case 409:
      return ErrorCode.CONFLICT;
    case 413:
      return ErrorCode.STORAGE_QUOTA_EXCEEDED;
    case 429:
      return ErrorCode.RATE_LIMITED;
    case 503:
      return ErrorCode.SERVICE_UNAVAILABLE;
    default:
      return statusCode >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.VALIDATION_ERROR;
  }
}

export const errorMiddleware = (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  // 1. Validation errors (Zod) -> 400 Bad Request
  if (err instanceof ZodError) {
    return res.status(400).json({
      code: ErrorCode.VALIDATION_ERROR,
      message: "Validation error",
      issues: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  // 2. Domain / business rule errors (AppError) -> dynamic status code
  if (err instanceof AppError) {
    const code = err.code ?? deriveErrorCodeFromStatus(err.statusCode);
    return res.status(err.statusCode).json({
      code,
      message: err.message,
    });
  }

  return res.status(500).json({
    code: ErrorCode.INTERNAL_ERROR,
    message: "Internal server error",
  });
};
