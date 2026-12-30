import { ErrorCode, ListReportsQuerySchema } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { Request, Response } from "express";
import type { ListReportsService } from "./service.ts";

export class ListReportsController {
  constructor(private service: Pick<ListReportsService, "execute">) {}

  handle = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user?.id;

    if (!userId) {
      throw new AppError("Unauthorized", 401, ErrorCode.UNAUTHORIZED);
    }

    const parseResult = ListReportsQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      throw new AppError(
        `Invalid query parameters: ${parseResult.error.message}`,
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    }

    const result = await this.service.execute(userId, parseResult.data);

    res.status(200).json(result);
  };
}
