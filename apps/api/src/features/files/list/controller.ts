import { ErrorCode, ListFilesQuerySchema } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { NextFunction, Request, Response } from "express";
import type { ListFilesService } from "./service.ts";

export function createListFilesController(service: Pick<ListFilesService, "execute">) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
      }

      const parseResult = ListFilesQuerySchema.safeParse(req.query);
      if (!parseResult.success) {
        throw new AppError(
          `Invalid query parameters: ${parseResult.error.message}`,
          400,
          ErrorCode.VALIDATION_ERROR,
        );
      }

      const result = await service.execute(userId, parseResult.data);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
