import { ErrorCode, RequestUploadBodySchema } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import { apiEnv } from "@health-vitals/platform/config/env";
import type { NextFunction, Request, Response } from "express";
import { db, logger, storage, uploadsBucket } from "@/container.ts";
import { RequestUploadService } from "./service.ts";

const service = new RequestUploadService(
  db,
  storage,
  logger,
  uploadsBucket,
  apiEnv.MAX_USER_STORAGE_BYTES,
);

export async function requestUploadController(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
    }

    const parseResult = RequestUploadBodySchema.safeParse(req.body);
    if (!parseResult.success) {
      throw new AppError(
        `Invalid request body: ${parseResult.error.message}`,
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    }

    const result = await service.execute(userId, parseResult.data.files);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}
