import { BulkFileIdsRequestSchema, ErrorCode } from "@health-vitals/contracts";
import { AppError, ValidationError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import { getRequestId } from "@/middlewares/http.logger";
import type { BulkReprocessFilesService } from "./service.ts";

export function createBulkReprocessFilesController(
  service: Pick<BulkReprocessFilesService, "execute">,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
      }

      const parsed = BulkFileIdsRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("Invalid request body", undefined, ErrorCode.VALIDATION_ERROR);
      }

      const result = await service.execute(userId, parsed.data.file_ids, getRequestId(req));
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
