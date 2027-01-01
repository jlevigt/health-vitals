import { dashboardCategorySchema } from "@health-vitals/contracts";
import { AppError } from "@health-vitals/platform";
import type { Request, Response } from "express";
import type { GetTrendsService } from "./service.ts";

export class GetTrendsController {
  constructor(private service: GetTrendsService) {}

  handle = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError("Unauthorized", 401);
    }

    const parsedCategory = dashboardCategorySchema.safeParse(req.params.category);
    if (!parsedCategory.success) {
      throw new AppError("Invalid category", 400);
    }

    const result = await this.service.execute(userId, parsedCategory.data);

    res.status(200).json(result);
  };
}
