import { apiEnv as env } from "@health-vitals/platform/config/env";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { logger } from "@/container.ts";
import { errorMiddleware } from "@/middlewares/error.middleware";
import { httpLogger } from "@/middlewares/http.logger";
import { createRateLimiter } from "@/middlewares/rate-limit.middleware";
import { securityHeadersMiddleware } from "@/middlewares/security-headers.middleware";
import { routes } from "@/routes.ts";

export const createApp = () => {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(securityHeadersMiddleware);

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

  const rateLimitEnabled =
    env.AUTH_RATE_LIMIT_ENABLED !== undefined
      ? env.AUTH_RATE_LIMIT_ENABLED === "true"
      : env.NODE_ENV !== "test";

  const strictAuthRateLimiter = createRateLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    maxRequests: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
    keyPrefix: "auth-strict",
    logger,
    enabled: rateLimitEnabled,
  });

  const sessionAuthRateLimiter = createRateLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    maxRequests: env.AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS,
    keyPrefix: "auth-session",
    logger,
    enabled: rateLimitEnabled,
  });

  app.use("/auth/login", strictAuthRateLimiter);
  app.use("/auth/register", strictAuthRateLimiter);
  app.use("/auth/password", strictAuthRateLimiter);

  app.use("/auth/refresh", sessionAuthRateLimiter);
  app.use("/auth/verify-email", sessionAuthRateLimiter);
  app.use("/auth/logout", sessionAuthRateLimiter);

  app.use(routes);

  app.use(errorMiddleware);

  return app;
};
