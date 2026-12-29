import { describe, expect, it, mock } from "bun:test";
import { ErrorCode } from "@health-vitals/contracts";
import { AppError, NotFoundError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { deriveErrorCodeFromStatus, errorMiddleware } from "./error.middleware.ts";

function createMockRes() {
  let statusCode = 200;
  let body: unknown;

  const res = {
    status: mock((code: number) => {
      statusCode = code;
      return res;
    }),
    json: mock((payload: unknown) => {
      body = payload;
      return res;
    }),
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe("errorMiddleware", () => {
  const req = {} as Request;
  const next = mock(() => {}) as unknown as NextFunction;

  it("serializes ZodError with VALIDATION_ERROR code and formatted issues", () => {
    const schema = z.object({
      email: z.string().email("Invalid email"),
      nested: z.object({ count: z.number() }),
    });
    const parsed = schema.safeParse({ email: "not-an-email", nested: { count: "bad" } });
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      return;
    }

    const { res, getStatus, getBody } = createMockRes();
    errorMiddleware(parsed.error, req, res, next);

    expect(getStatus()).toBe(400);
    expect(getBody()).toEqual({
      code: ErrorCode.VALIDATION_ERROR,
      message: "Validation error",
      issues: [
        { path: "email", message: "Invalid email" },
        { path: "nested.count", message: expect.any(String) },
      ],
    });
  });

  it("preserves explicit AppError.code in JSON response", () => {
    const { res, getStatus, getBody } = createMockRes();
    const err = new NotFoundError("File not found", ErrorCode.FILE_NOT_FOUND);

    errorMiddleware(err, req, res, next);

    expect(getStatus()).toBe(404);
    expect(getBody()).toEqual({
      code: ErrorCode.FILE_NOT_FOUND,
      message: "File not found",
    });
  });

  it("derives a default code from statusCode when AppError.code is omitted", () => {
    const cases: Array<[number, ErrorCode]> = [
      [400, ErrorCode.VALIDATION_ERROR],
      [401, ErrorCode.UNAUTHORIZED],
      [403, ErrorCode.FORBIDDEN],
      [404, ErrorCode.NOT_FOUND],
      [409, ErrorCode.CONFLICT],
      [413, ErrorCode.STORAGE_QUOTA_EXCEEDED],
      [429, ErrorCode.RATE_LIMITED],
      [503, ErrorCode.SERVICE_UNAVAILABLE],
      [500, ErrorCode.INTERNAL_ERROR],
      [502, ErrorCode.INTERNAL_ERROR],
      [418, ErrorCode.VALIDATION_ERROR],
    ];

    for (const [statusCode, expectedCode] of cases) {
      expect(deriveErrorCodeFromStatus(statusCode)).toBe(expectedCode);

      const { res, getStatus, getBody } = createMockRes();
      errorMiddleware(new AppError("msg", statusCode), req, res, next);

      expect(getStatus()).toBe(statusCode);
      expect(getBody()).toEqual({
        code: expectedCode,
        message: "msg",
      });
    }
  });

  it("serializes unknown errors as 500 INTERNAL_ERROR without leaking error details", () => {
    const { res, getStatus, getBody } = createMockRes();
    errorMiddleware(new Error("secret database stack trace"), req, res, next);

    expect(getStatus()).toBe(500);
    expect(getBody()).toEqual({
      code: ErrorCode.INTERNAL_ERROR,
      message: "Internal server error",
    });
  });
});
