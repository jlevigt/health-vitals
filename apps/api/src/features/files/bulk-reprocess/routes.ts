import { Router } from "express";
import { db, getQueue, logger } from "@/container.ts";
import { createBulkReprocessFilesController } from "./controller.ts";
import { BulkReprocessFilesService } from "./service.ts";

const router = Router();
const service = new BulkReprocessFilesService(db, logger, async () => {
  const queue = await getQueue();
  return queue.channel;
});
const bulkReprocessFilesController = createBulkReprocessFilesController(service);

router.post("/", bulkReprocessFilesController);

export { router as bulkReprocessFilesRouter };
