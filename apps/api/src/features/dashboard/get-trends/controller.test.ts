import { describe, expect, it, mock } from "bun:test";
import type { DashboardCategory, DashboardResponse } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { Request, Response } from "express";
import { GetTrendsController } from "./controller.ts";
import type { GetTrendsService } from "./service.ts";

function createMockResponse() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("GetTrendsController", () => {
  it("accepts all and expanded clinical dashboard categories", async () => {
    const execute = mock(
      async (_userId: string, category: DashboardCategory): Promise<DashboardResponse> => ({
        category,
        series: [],
      }),
    );
    const controller = new GetTrendsController({ execute } as unknown as GetTrendsService);

    for (const category of [
      "all",
      "lipid_panel",
      "liver_function",
      "hematology",
      "hormones",
      "blood_pressure",
      "other",
    ] as const) {
      const req = { user: { id: "user-1" }, params: { category } } as unknown as Request;
      const res = createMockResponse();

      await controller.handle(req, res as unknown as Response);

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ category, series: [] });
    }

    expect(execute).toHaveBeenCalledTimes(7);
  });

  it("rejects invalid categories with 400 AppError", async () => {
    const execute = mock(async () => ({ category: "all", series: [] }));
    const controller = new GetTrendsController({ execute } as unknown as GetTrendsService);
    const req = {
      user: { id: "user-1" },
      params: { category: "invalid_panel" },
    } as unknown as Request;
    const res = createMockResponse();

    await expect(controller.handle(req, res as unknown as Response)).rejects.toMatchObject({
      statusCode: 400,
      message: "Invalid category",
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests with 401 AppError", async () => {
    const execute = mock(async () => ({ category: "all", series: [] }));
    const controller = new GetTrendsController({ execute } as unknown as GetTrendsService);
    const req = { params: { category: "all" } } as unknown as Request;
    const res = createMockResponse();

    try {
      await controller.handle(req, res as unknown as Response);
      throw new Error("Expected unauthorized error");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).statusCode).toBe(401);
    }
    expect(execute).not.toHaveBeenCalled();
  });
});
