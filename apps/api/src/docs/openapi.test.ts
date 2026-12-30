import { describe, expect, it } from "bun:test";
import {
  DocumentCategory,
  ErrorCode,
  FileStatus,
  SUPPORTED_FILE_MIME_TYPES,
} from "@health-vitals/contracts";
import express from "express";
import request from "supertest";
import { buildOpenApiDocument } from "./openapi.ts";
import { docsRouter } from "./routes.ts";

function createDocsTestApp() {
  const app = express();
  app.use("/", docsRouter);
  return app;
}

describe("OpenAPI & Swagger UI Docs", () => {
  const app = createDocsTestApp();

  it("serves a valid OpenAPI 3.0.3 JSON specification at GET /openapi.json", async () => {
    const res = await request(app).get("/openapi.json");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body.openapi).toBe("3.0.3");
    expect(res.body.info.title).toBe("Health Vitals API");
    expect(Array.isArray(res.body.servers)).toBe(true);
    expect(res.body.servers.map((s: { url: string }) => s.url)).toEqual([
      "https://api.binderlex.com",
      "http://localhost:3000",
    ]);
  });

  it("documents every implemented API endpoint and HTTP method", () => {
    const doc = buildOpenApiDocument() as {
      paths: Record<string, Record<string, unknown>>;
    };

    const expectedOperations: Array<[string, string]> = [
      ["/health", "get"],
      ["/health/live", "get"],
      ["/v1/auth/register", "post"],
      ["/v1/auth/login", "post"],
      ["/v1/auth/verify-email", "get"],
      ["/v1/auth/verify-email", "post"],
      ["/v1/auth/refresh", "post"],
      ["/v1/auth/logout", "post"],
      ["/v1/auth/password/recovery/request", "post"],
      ["/v1/auth/password/reset", "post"],
      ["/v1/auth/password/change", "post"],
      ["/v1/files/uploads", "post"],
      ["/v1/files/bulk-delete", "post"],
      ["/v1/files/reprocess", "post"],
      ["/v1/files/{file_id}/upload-complete", "post"],
      ["/v1/files", "get"],
      ["/v1/files/{file_id}", "delete"],
      ["/v1/reports", "get"],
      ["/v1/reports/{id}/observations", "get"],
      ["/v1/dashboard/{category}", "get"],
    ];

    for (const [pathKey, method] of expectedOperations) {
      expect(doc.paths[pathKey]).toBeDefined();
      expect(doc.paths[pathKey]?.[method]).toBeDefined();
    }

    expect(Object.keys(doc.paths).length).toBe(19);
  });

  it("generates component schemas directly from @health-vitals/contracts Zod schemas", () => {
    const doc = buildOpenApiDocument() as {
      components: {
        securitySchemes: Record<string, { description?: string }>;
        schemas: Record<string, Record<string, unknown>>;
      };
    };

    expect(doc.components.securitySchemes.bearerAuth).toBeDefined();
    expect(doc.components.securitySchemes.refreshCookie).toBeDefined();
    expect(doc.components.securitySchemes.refreshCookie?.description).toContain("/v1/auth");

    // Verify FileStatus enum values match @health-vitals/contracts exactly
    expect(doc.components.schemas.FileStatus?.enum).toEqual(Object.values(FileStatus));

    // Verify ErrorCode & error response schemas match @health-vitals/contracts
    expect(doc.components.schemas.ErrorCode?.enum).toEqual(Object.values(ErrorCode));
    expect(doc.components.schemas.ErrorResponse?.required).toEqual(["code", "message"]);
    expect(doc.components.schemas.ValidationErrorResponse?.required).toEqual([
      "code",
      "message",
      "issues",
    ]);

    // Verify Zod min/max constraints propagate to RequestUploadBody and FileUploadItem
    const uploadFilesProp = (
      doc.components.schemas.RequestUploadBody?.properties as Record<
        string,
        Record<string, unknown>
      >
    )?.files;
    expect(uploadFilesProp?.minItems).toBe(1);
    expect(uploadFilesProp?.maxItems).toBe(10);

    const fileUploadSizeProp = (
      doc.components.schemas.FileUploadItem?.properties as Record<string, Record<string, unknown>>
    )?.size_bytes;
    expect(fileUploadSizeProp?.maximum).toBe(15 * 1024 * 1024);

    // Verify supported MIME types and document taxonomy enums propagate to OpenAPI
    expect(doc.components.schemas.SupportedFileMimeType?.enum).toEqual([
      ...SUPPORTED_FILE_MIME_TYPES,
    ]);
    expect(doc.components.schemas.DocumentCategory?.enum).toEqual(Object.values(DocumentCategory));

    const fileUploadContentTypeProp = (
      doc.components.schemas.FileUploadItem?.properties as Record<string, Record<string, unknown>>
    )?.content_type;
    expect(fileUploadContentTypeProp?.enum).toEqual([...SUPPORTED_FILE_MIME_TYPES]);
    expect(fileUploadContentTypeProp?.default).toBe("application/pdf");

    // Verify BulkFileIdsRequest constraints and response schemas
    const bulkFileIdsProp = (
      doc.components.schemas.BulkFileIdsRequest?.properties as Record<
        string,
        Record<string, unknown>
      >
    )?.file_ids;
    expect(bulkFileIdsProp?.minItems).toBe(1);
    expect(bulkFileIdsProp?.maxItems).toBe(50);
    expect(doc.components.schemas.BulkDeleteFilesResponse?.required).toEqual([
      "deleted_ids",
      "not_found_ids",
    ]);
    expect(doc.components.schemas.BulkReprocessFilesResponse?.required).toEqual([
      "queued_ids",
      "skipped_ids",
    ]);

    // Verify DashboardCategory enum matches controller allow-list
    expect(doc.components.schemas.DashboardCategory?.enum).toEqual([
      "lipid_panel",
      "glucose_metabolism",
      "renal_function",
    ]);

    // Ensure no $schema metadata leaked into OpenAPI 3.0 component schemas
    for (const schema of Object.values(doc.components.schemas)) {
      expect(schema.$schema).toBeUndefined();
    }
  });

  it("documents 429 rate-limit responses on all /v1/auth/* endpoints and 413 quota response on POST /v1/files/uploads", () => {
    const doc = buildOpenApiDocument() as {
      paths: Record<
        string,
        Record<
          string,
          {
            responses: Record<string, { description?: string; headers?: Record<string, unknown> }>;
          }
        >
      >;
    };

    const authOperations: Array<[string, string]> = [
      ["/v1/auth/register", "post"],
      ["/v1/auth/login", "post"],
      ["/v1/auth/verify-email", "get"],
      ["/v1/auth/verify-email", "post"],
      ["/v1/auth/refresh", "post"],
      ["/v1/auth/logout", "post"],
      ["/v1/auth/password/recovery/request", "post"],
      ["/v1/auth/password/reset", "post"],
      ["/v1/auth/password/change", "post"],
    ];

    for (const [pathKey, method] of authOperations) {
      const rateLimitResp = doc.paths[pathKey]?.[method]?.responses["429"];
      expect(rateLimitResp).toBeDefined();
      expect(rateLimitResp?.headers?.["Retry-After"]).toBeDefined();
    }

    const quotaResp = doc.paths["/v1/files/uploads"]?.post?.responses["413"];
    expect(quotaResp).toBeDefined();
    expect(quotaResp?.description).toContain("Storage quota exceeded");
  });

  it("documents cursor pagination query params, envelopes, and 400 responses on list endpoints", () => {
    const doc = buildOpenApiDocument() as {
      components: { schemas: Record<string, Record<string, unknown>> };
      paths: Record<
        string,
        Record<
          string,
          {
            parameters?: Array<{ name: string; in: string }>;
            responses: Record<string, { description?: string }>;
          }
        >
      >;
    };

    for (const pathKey of ["/v1/files", "/v1/reports", "/v1/reports/{id}/observations"]) {
      const op = doc.paths[pathKey]?.get;
      expect(op).toBeDefined();
      const paramNames = (op?.parameters ?? []).map((p) => p.name);
      expect(paramNames).toContain("limit");
      expect(paramNames).toContain("cursor");
      expect(op?.responses["400"]).toBeDefined();
    }

    expect(doc.components.schemas.ListFilesResponse?.required).toEqual([
      "files",
      "next_cursor",
      "has_more",
    ]);
    expect(doc.components.schemas.ListReportsResponse?.required).toEqual([
      "reports",
      "next_cursor",
      "has_more",
    ]);
    expect(doc.components.schemas.ListObservationsResponse?.required).toEqual([
      "observations",
      "next_cursor",
      "has_more",
    ]);
  });

  it("does not leak environment secrets or internal credentials in /openapi.json", async () => {
    const res = await request(app).get("/openapi.json");
    const serialized = JSON.stringify(res.body);

    expect(serialized).not.toContain("DATABASE_URL");
    expect(serialized).not.toContain("SECRET_JWT_KEY");
    expect(serialized).not.toContain("GEMINI_API_KEY");
    expect(serialized).not.toContain("RESEND_API_KEY");
    expect(serialized).not.toContain("STORAGE_SECRET_KEY");
  });

  it("serves Swagger UI HTML at GET /docs/ pointing to /openapi.json", async () => {
    const res = await request(app).get("/docs/");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("Health Vitals API Docs");
    expect(res.text).toContain('id="swagger-ui"');
    expect(res.text).toContain("swagger-ui-init.js");

    const initJs = await request(app).get("/docs/swagger-ui-init.js");
    expect(initJs.status).toBe(200);
    expect(initJs.text).toContain("/openapi.json");
  });
});
