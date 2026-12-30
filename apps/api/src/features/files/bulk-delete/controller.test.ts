import { describe, expect, it, mock } from "bun:test";
import { AppError, ValidationError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { createBulkDeleteFilesController } from "./controller.ts";

function createMockResponse() {
  const res = {
    status: mock(() => res),
    json: mock(() => res),
  } as unknown as Response;
  return res;
}

describe("bulkDeleteFilesController", () => {
  const idA = "11111111-1111-4111-8111-111111111111";
  const idB = "22222222-2222-4222-8222-222222222222";

  it("validates body and forwards userId and file_ids to service", async () => {
    const execute = mock(async () => ({ deleted_ids: [idA], not_found_ids: [idB] }));
    const controller = createBulkDeleteFilesController({ execute });
    const req = {
      user: { id: "user-1" },
      body: { file_ids: [idA, idB] },
    } as unknown as Request;
    const res = createMockResponse();
    const next = mock(() => {}) as unknown as NextFunction;

    await controller(req, res, next);

    expect(execute).toHaveBeenCalledWith("user-1", [idA, idB]);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ deleted_ids: [idA], not_found_ids: [idB] });
    expect(next).not.toHaveBeenCalled();
  });

  it("passes ValidationError to next for invalid body and AppError 401 when unauthenticated", async () => {
    const execute = mock(async () => ({ deleted_ids: [], not_found_ids: [] }));
    const controller = createBulkDeleteFilesController({ execute });
    const next = mock((_err?: unknown) => {});

    await controller(
      { user: { id: "user-1" }, body: { file_ids: [] } } as unknown as Request,
      createMockResponse(),
      next as unknown as NextFunction,
    );
    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(ValidationError);

    await controller(
      { body: { file_ids: [idA] } } as unknown as Request,
      createMockResponse(),
      next as unknown as NextFunction,
    );
    expect(next.mock.calls[1]?.[0]).toBeInstanceOf(AppError);
    expect((next.mock.calls[1]?.[0] as AppError).statusCode).toBe(401);
    expect(execute).not.toHaveBeenCalled();
  });
});
