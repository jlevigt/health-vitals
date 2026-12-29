import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import request from "supertest";
import {
  DOCS_CSP,
  HSTS_HEADER_VALUE,
  isDocsPath,
  STRICT_API_CSP,
  securityHeadersMiddleware,
} from "./security-headers.middleware.ts";

function createTestApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(securityHeadersMiddleware);
  app.get("/health/live", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });
  app.get("/openapi.json", (_req, res) => {
    res.status(200).json({ openapi: "3.0.3" });
  });
  app.get("/docs", (_req, res) => {
    res.status(200).type("html").send("<html><body>Swagger UI</body></html>");
  });
  app.get("/docs/swagger-ui.css", (_req, res) => {
    res.status(200).type("text/css").send("body {}");
  });
  app.get("/docs-other", (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.get("/boom", (_req, res) => {
    res.status(500).json({ message: "boom" });
  });
  return app;
}

describe("securityHeadersMiddleware", () => {
  it("matches only /docs and /docs/* as docs paths", () => {
    expect(isDocsPath("/docs")).toBe(true);
    expect(isDocsPath("/docs/")).toBe(true);
    expect(isDocsPath("/docs/swagger-ui-bundle.js")).toBe(true);
    expect(isDocsPath("/docs-other")).toBe(false);
    expect(isDocsPath("/openapi.json")).toBe(false);
    expect(isDocsPath("/health/live")).toBe(false);
  });

  it("sets strict security headers and omits x-powered-by on API endpoints", async () => {
    const app = createTestApp();

    for (const targetPath of ["/health/live", "/openapi.json", "/docs-other", "/boom"]) {
      const res = await request(app).get(targetPath);
      expect(res.headers["strict-transport-security"]).toBe(HSTS_HEADER_VALUE);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["x-frame-options"]).toBe("DENY");
      expect(res.headers["referrer-policy"]).toBe("no-referrer");
      expect(res.headers["content-security-policy"]).toBe(STRICT_API_CSP);
      expect(res.headers["x-powered-by"]).toBeUndefined();
    }
  });

  it("uses relaxed Swagger UI CSP on /docs and /docs/* while keeping all other headers strict", async () => {
    const app = createTestApp();

    for (const targetPath of ["/docs", "/docs/swagger-ui.css"]) {
      const res = await request(app).get(targetPath);
      expect(res.status).toBe(200);
      expect(res.headers["strict-transport-security"]).toBe(HSTS_HEADER_VALUE);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["x-frame-options"]).toBe("DENY");
      expect(res.headers["referrer-policy"]).toBe("no-referrer");
      expect(res.headers["content-security-policy"]).toBe(DOCS_CSP);
      expect(res.headers["x-powered-by"]).toBeUndefined();
    }
  });

  it("is wired early in apps/api/src/app.ts with x-powered-by disabled", () => {
    const appSource = fs.readFileSync(path.resolve(import.meta.dir, "../app.ts"), "utf-8");
    const disableIndex = appSource.indexOf('app.disable("x-powered-by")');
    const middlewareIndex = appSource.indexOf("app.use(securityHeadersMiddleware)");
    const routesIndex = appSource.indexOf("app.use(routes)");

    expect(disableIndex).toBeGreaterThan(-1);
    expect(middlewareIndex).toBeGreaterThan(-1);
    expect(routesIndex).toBeGreaterThan(middlewareIndex);
  });
});
