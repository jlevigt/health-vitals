import { Router } from "express";
import { db, getQueue, logger } from "@/container.ts";
import { createConfirmUploadController } from "./controller.ts";
import { ConfirmUploadService } from "./service.ts";

const router = Router();
const service = new ConfirmUploadService(db, logger, async () => {
  const queue = await getQueue();
  return queue.channel;
});
const confirmUploadController = createConfirmUploadController(service);

router.post("/:file_id/upload-complete", confirmUploadController);

export { router as confirmUploadRouter };
