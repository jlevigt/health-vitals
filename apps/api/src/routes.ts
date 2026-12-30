import { type NextFunction, type Request, type Response, Router } from "express";
import { docsRouter } from "@/docs/routes.ts";
import { authenticateUserRouter } from "@/features/auth/login/routes.ts";
import { logoutRouter } from "@/features/auth/logout/routes.ts";
import { passwordRouter } from "@/features/auth/password/routes.ts";
import { refreshRouter } from "@/features/auth/refresh/routes.ts";
import { createUserRouter } from "@/features/auth/register/routes.ts";
import { verifyEmailRouter } from "@/features/auth/verify-email/routes.ts";
import { dashboardRouter } from "@/features/dashboard/get-trends/routes.ts";

import { filesRouter } from "@/features/files/routes.ts";
import { healthRouter } from "@/features/health/routes.ts";
import { metricsRouter } from "@/features/metrics/routes.ts";
import { listReportsRouter } from "@/features/reports/list/routes.ts";
import { listReportObservationsRouter } from "@/features/reports/list-observations/routes.ts";

export const LEGACY_DOMAIN_PREFIXES = ["/auth", "/files", "/reports", "/dashboard"] as const;

export function legacyDeprecationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const pathname = req.originalUrl.split("?")[0] || req.path;
  res.setHeader("Deprecation", "true");
  res.setHeader("Link", `</v1${pathname}>; rel="successor-version"`);
  next();
}

const domainRouter = Router();

// === Auth Routes ===
domainRouter.use("/auth/register", createUserRouter);
domainRouter.use("/auth/login", authenticateUserRouter);
domainRouter.use("/auth/verify-email", verifyEmailRouter);
domainRouter.use("/auth/refresh", refreshRouter);
domainRouter.use("/auth/logout", logoutRouter);
domainRouter.use("/auth/password", passwordRouter);

// === File Upload Routes (async processing) ===
domainRouter.use("/files", filesRouter);

// === Report Routes (read-only after processing) ===
domainRouter.use("/reports", listReportsRouter);
domainRouter.use("/reports", listReportObservationsRouter);

// === Dashboard Routes ===
domainRouter.use("/dashboard", dashboardRouter);

const routes = Router();

// === Unversioned Operational & Contract Endpoints ===
routes.use("/health", healthRouter);
routes.use("/metrics", metricsRouter);
routes.use("/", docsRouter);

// === Versioned API (canonical) ===
routes.use("/v1", domainRouter);

// === Legacy Unversioned Aliases (deprecated; removed after client migration) ===
routes.use([...LEGACY_DOMAIN_PREFIXES], legacyDeprecationMiddleware);
routes.use("/", domainRouter);

export { routes };
