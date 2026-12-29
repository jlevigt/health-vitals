import { describe, expect, it } from "bun:test";
import { ErrorCode } from "@health-vitals/contracts";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "./app.error.ts";

describe("AppError hierarchy", () => {
  it("preserves backwards-compatible constructors without an explicit code", () => {
    const base = new AppError("Bad request");
    expect(base.message).toBe("Bad request");
    expect(base.statusCode).toBe(400);
    expect(base.code).toBeUndefined();
    expect(base.name).toBe("AppError");

    const notFound = new NotFoundError("Missing");
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBeUndefined();

    const validation = new ValidationError("Invalid", { email: ["bad"] });
    expect(validation.statusCode).toBe(400);
    expect(validation.errors).toEqual({ email: ["bad"] });
    expect(validation.code).toBeUndefined();

    expect(new UnauthorizedError().statusCode).toBe(401);
    expect(new ForbiddenError().statusCode).toBe(403);
    expect(new ConflictError().statusCode).toBe(409);
  });

  it("stores an optional standardized ErrorCode on AppError and subclasses", () => {
    const appErr = new AppError("Invalid credentials", 401, ErrorCode.INVALID_CREDENTIALS);
    expect(appErr.statusCode).toBe(401);
    expect(appErr.code).toBe(ErrorCode.INVALID_CREDENTIALS);

    const notFound = new NotFoundError("File not found", ErrorCode.FILE_NOT_FOUND);
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBe(ErrorCode.FILE_NOT_FOUND);

    const validation = new ValidationError("Invalid input", undefined, ErrorCode.VALIDATION_ERROR);
    expect(validation.statusCode).toBe(400);
    expect(validation.code).toBe(ErrorCode.VALIDATION_ERROR);

    const unauthorized = new UnauthorizedError(
      "Incorrect current password",
      ErrorCode.INCORRECT_CURRENT_PASSWORD,
    );
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.code).toBe(ErrorCode.INCORRECT_CURRENT_PASSWORD);

    const forbidden = new ForbiddenError("Verify email", ErrorCode.EMAIL_NOT_VERIFIED);
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.code).toBe(ErrorCode.EMAIL_NOT_VERIFIED);

    const conflict = new ConflictError("Email exists", ErrorCode.EMAIL_ALREADY_IN_USE);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.code).toBe(ErrorCode.EMAIL_ALREADY_IN_USE);
  });
});
