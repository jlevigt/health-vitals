import { ConfirmUploadBodySchema, ErrorCode } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { getRequestId } from "@/middlewares/http.logger";
import type { ConfirmUploadService } from "./service.ts";

export function createConfirmUploadController(service: Pick<ConfirmUploadService, "execute">) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
      }

      const { file_id } = req.params as { file_id: string };
      if (!file_id) {
        throw new AppError("File ID is required", 400, ErrorCode.VALIDATION_ERROR);
      }

      const parseResult = ConfirmUploadBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        throw new AppError(
          `Invalid request body: ${parseResult.error.message}`,
          400,
          ErrorCode.VALIDATION_ERROR,
        );
      }

      const result = await service.execute(
        userId,
        file_id,
        parseResult.data.etag,
        parseResult.data.checksum,
        getRequestId(req),
      );

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
