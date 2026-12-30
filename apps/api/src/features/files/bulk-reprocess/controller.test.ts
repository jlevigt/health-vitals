import { describe, expect, it, mock } from "bun:test";
import { AppError, ValidationError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { createBulkReprocessFilesController } from "./controller.ts";

function createMockResponse() {
  const res = {
    status: mock(() => res),
    json: mock(() => res),
  } as unknown as Response;
  return res;
}

describe("bulkReprocessFilesController", () => {
  const idA = "11111111-1111-4111-8111-111111111111";
  const idB = "22222222-2222-4222-8222-222222222222";

  it("forwards req.requestId and validated file_ids to service", async () => {
    const execute = mock(async () => ({ queued_ids: [idA], skipped_ids: [idB] }));
    const controller = createBulkReprocessFilesController({ execute });
    const req = {
      user: { id: "user-1" },
      body: { file_ids: [idA, idB] },
      headers: {},
      requestId: "req-bulk-corr-77",
    } as unknown as Request;
    const res = createMockResponse();
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(req, res, next);

    expect(execute).toHaveBeenCalledWith("user-1", [idA, idB], "req-bulk-corr-77");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ queued_ids: [idA], skipped_ids: [idB] });
    expect(next).not.toHaveBeenCalled();
  });

  it("passes ValidationError for duplicate IDs and AppError 401 when unauthenticated", async () => {
    const execute = mock(async () => ({ queued_ids: [], skipped_ids: [] }));
    const controller = createBulkReprocessFilesController({ execute });
    const next = mock((_err?: unknown) => {});

    await controller(
      { user: { id: "user-1" }, body: { file_ids: [idA, idA] }, headers: {} } as unknown as Request,
      createMockResponse(),
      next as unknown as NextFunction,
    );
    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(ValidationError);

    await controller(
      { body: { file_ids: [idA] }, headers: {} } as unknown as Request,
      createMockResponse(),
      next as unknown as NextFunction,
    );
    expect(next.mock.calls[1]?.[0]).toBeInstanceOf(AppError);
    expect((next.mock.calls[1]?.[0] as AppError).statusCode).toBe(401);
    expect(execute).not.toHaveBeenCalled();
  });
});
