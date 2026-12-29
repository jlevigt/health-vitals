import { Router } from "express";
import { db, logger } from "@/container.ts";
import { createListFilesController } from "./controller.ts";
import { ListFilesService } from "./service.ts";

const router = Router();
const service = new ListFilesService(db, logger);
const listFilesController = createListFilesController(service);

router.get("/", listFilesController);

export { router as listFilesRouter };
