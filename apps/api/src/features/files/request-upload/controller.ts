import {
  ErrorCode,
  type FileUploadItem,
  RequestUploadBodySchema,
  type RequestUploadResponse,
  SUPPORTED_FILE_MIME_TYPES,
} from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import { apiEnv } from "@health-vitals/platform/config/env";
import type { NextFunction, Request, Response } from "express";
import { db, logger, storage, uploadsBucket } from "@/container.ts";
import { RequestUploadService } from "./service.ts";

export interface RequestUploadUseCase {
  execute(userId: string, files: FileUploadItem[]): Promise<RequestUploadResponse>;
}

export function createRequestUploadController(useCase: RequestUploadUseCase) {
  return async function requestUploadController(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
      }

      const parseResult = RequestUploadBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        const hasInvalidFileType = parseResult.error.issues.some((issue) =>
          issue.path.includes("content_type"),
        );
        if (hasInvalidFileType) {
          throw new AppError(
            `Unsupported file type. Allowed MIME types: ${SUPPORTED_FILE_MIME_TYPES.join(", ")}`,
            400,
            ErrorCode.INVALID_FILE_TYPE,
          );
        }

        throw new AppError(
          `Invalid request body: ${parseResult.error.message}`,
          400,
          ErrorCode.VALIDATION_ERROR,
        );
      }

      const result = await useCase.execute(userId, parseResult.data.files);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };
}

const service = new RequestUploadService(
  db,
  storage,
  logger,
  uploadsBucket,
  apiEnv.MAX_USER_STORAGE_BYTES,
);

export const requestUploadController = createRequestUploadController(service);
