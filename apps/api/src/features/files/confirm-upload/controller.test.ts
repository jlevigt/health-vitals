import { describe, expect, it, mock } from "bun:test";
import { FileStatus } from "@health-vitals/contracts";
import type { NextFunction, Request, Response } from "express";
import { createConfirmUploadController } from "./controller.ts";

function createMockResponse() {
  const res = {
    status: mock(() => res),
    json: mock(() => res),
  } as unknown as Response;
  return res;
}

describe("confirmUploadController", () => {
  it("forwards req.requestId to ConfirmUploadService.execute", async () => {
    const fileId = "11111111-1111-4111-8111-111111111111";
    const execute = mock(async () => ({ file_id: fileId, status: FileStatus.QUEUED }));
    const controller = createConfirmUploadController({ execute });

    const req = {
      user: { id: "user-1" },
      params: { file_id: fileId },
      body: { etag: "etag-1", checksum: "sha-1" },
      headers: {},
      requestId: "req-corr-42",
    } as unknown as Request;
    const res = createMockResponse();
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(req, res, next);

    expect(execute).toHaveBeenCalledWith("user-1", fileId, "etag-1", "sha-1", "req-corr-42");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ file_id: fileId, status: FileStatus.QUEUED });
    expect(next).not.toHaveBeenCalled();
  });

  it("falls back to req.id when req.requestId is absent and passes undefined if neither is set", async () => {
    const fileId = "11111111-1111-4111-8111-111111111111";
    const execute = mock(async () => ({ file_id: fileId, status: FileStatus.QUEUED }));
    const controller = createConfirmUploadController({ execute });
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(
      {
        user: { id: "user-1" },
        params: { file_id: fileId },
        body: {},
        headers: {},
        id: "pino-id-99",
      } as unknown as Request,
      createMockResponse(),
      next,
    );
    expect(execute).toHaveBeenCalledWith("user-1", fileId, undefined, undefined, "pino-id-99");

    await controller(
      {
        user: { id: "user-1" },
        params: { file_id: fileId },
        body: {},
        headers: {},
      } as unknown as Request,
      createMockResponse(),
      next,
    );
    expect(execute).toHaveBeenCalledWith("user-1", fileId, undefined, undefined, undefined);
  });
});
