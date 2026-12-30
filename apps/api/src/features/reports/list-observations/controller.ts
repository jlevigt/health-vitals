import { ErrorCode, ListObservationsQuerySchema } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { Request, Response } from "express";
import type { ListReportObservationsService } from "./service.ts";

export class ListReportObservationsController {
  constructor(private service: Pick<ListReportObservationsService, "execute">) {}

  handle = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user?.id;
    const { id: reportId } = req.params;

    if (!userId) {
      throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
    }

    if (!reportId) {
      throw new AppError("Report ID is required.", 400, ErrorCode.VALIDATION_ERROR);
    }

    const parseResult = ListObservationsQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      throw new AppError(
        `Invalid query parameters: ${parseResult.error.message}`,
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    }

    const result = await this.service.execute(userId, reportId as string, parseResult.data);

    res.status(200).json(result);
  };
}
