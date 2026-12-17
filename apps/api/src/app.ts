import { apiEnv as env } from "@health-vitals/platform/config/env";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { errorMiddleware } from "@/middlewares/error.middleware";
import { httpLogger } from "@/middlewares/http.logger";
import { routes } from "@/routes.ts";

export const createApp = () => {
  const app = express();
  const allowedOrigins =
    env.NODE_ENV === "production"
      ? [env.WEB_URL || "https://binderlex.com"]
      : ["http://localhost:5173"];

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );

  app.use(httpLogger);
  app.use(express.json());
  app.use(cookieParser());

  app.use(routes);

  app.use(errorMiddleware);

  return app;
};
