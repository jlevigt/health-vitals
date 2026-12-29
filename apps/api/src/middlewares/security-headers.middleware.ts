import type { NextFunction, Request, Response } from "express";

export const HSTS_HEADER_VALUE = "max-age=31536000; includeSubDomains";
export const STRICT_API_CSP = "default-src 'none'; frame-ancestors 'none'";
export const DOCS_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'";

export function isDocsPath(path: string): boolean {
  return path === "/docs" || path.startsWith("/docs/");
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Strict-Transport-Security", HSTS_HEADER_VALUE);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", isDocsPath(req.path) ? DOCS_CSP : STRICT_API_CSP);
  next();
}
