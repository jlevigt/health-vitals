import { Router } from "express";
import { db, logger, storage, uploadsBucket } from "@/container.ts";
import { createBulkDeleteFilesController } from "./controller.ts";
import { BulkDeleteFilesService } from "./service.ts";

const router = Router();
const service = new BulkDeleteFilesService(db, storage, logger, uploadsBucket);
const bulkDeleteFilesController = createBulkDeleteFilesController(service);

router.post("/", bulkDeleteFilesController);

export { router as bulkDeleteFilesRouter };
