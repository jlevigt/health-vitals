import { describe, expect, it, mock } from "bun:test";
import { ErrorCode } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { createRequestUploadController } from "./controller.ts";

function createMockResponse() {
  const res = {
    status: mock(() => res),
    json: mock(() => res),
  } as unknown as Response;
  return res;
}

describe("requestUploadController", () => {
  it("defaults omitted content_type to application/pdf for backward compatibility", async () => {
    const execute = mock(async () => ({
      files: [
        {
          file_id: "11111111-1111-4111-8111-111111111111",
          object_key: "user-1/11111111-1111-4111-8111-111111111111.pdf",
          upload_url: "https://storage.example.com/upload",
          expires_at: "2026-12-30T00:00:00.000Z",
        },
      ],
    }));
    const controller = createRequestUploadController({ execute });

    const req = {
      user: { id: "user-1" },
      body: {
        files: [{ original_filename: "legacy.pdf", size_bytes: 2048 }],
      },
    } as unknown as Request;
    const res = createMockResponse();
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(req, res, next);

    expect(execute).toHaveBeenCalledWith("user-1", [
      {
        original_filename: "legacy.pdf",
        size_bytes: 2048,
        content_type: "application/pdf",
      },
    ]);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects unsupported content_type with 400 ErrorCode.INVALID_FILE_TYPE", async () => {
    const execute = mock(async () => ({ files: [] }));
    const controller = createRequestUploadController({ execute });

    const req = {
      user: { id: "user-1" },
      body: {
        files: [
          {
            original_filename: "malware.exe",
            size_bytes: 512,
            content_type: "application/x-msdownload",
          },
        ],
      },
    } as unknown as Request;
    const res = createMockResponse();
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(req, res, next);

    expect(execute).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    const err = (next as unknown as ReturnType<typeof mock>).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe(ErrorCode.INVALID_FILE_TYPE);
  });

  it("rejects non-content_type validation failures with 400 ErrorCode.VALIDATION_ERROR", async () => {
    const execute = mock(async () => ({ files: [] }));
    const controller = createRequestUploadController({ execute });

    const req = {
      user: { id: "user-1" },
      body: {
        files: [
          {
            original_filename: "",
            size_bytes: 512,
            content_type: "image/png",
          },
        ],
      },
    } as unknown as Request;
    const res = createMockResponse();
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(req, res, next);

    expect(execute).not.toHaveBeenCalled();
    const err = (next as unknown as ReturnType<typeof mock>).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
  });
});
