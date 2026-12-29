import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import request from "supertest";

const TEST_ENV_DEFAULTS: Record<string, string> = {
  AUTH_RATE_LIMIT_ENABLED: "true",
  AUTH_RATE_LIMIT_MAX_REQUESTS: "2",
  AUTH_RATE_LIMIT_SESSION_MAX_REQUESTS: "2",
  AUTH_RATE_LIMIT_WINDOW_MS: "60000",
  DATABASE_URL: "postgres://test:test@127.0.0.1:5432/test?sslmode=disable",
  MAIL_PROVIDER: "mock",
  NODE_ENV: "test",
  RABBITMQ_URL: "amqp://test:test@127.0.0.1:5672",
  SECRET_JWT_KEY: "unit-test-jwt-secret-key",
  STORAGE_ACCESS_KEY: "test-access-key",
  STORAGE_BUCKET: "lab-reports-test",
  STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  STORAGE_REGION: "us-east-1",
  STORAGE_SECRET_KEY: "test-secret-key",
};

describe("API /v1 versioning, legacy deprecation headers, and rate limits", () => {
  const savedEnv = new Map<string, string | undefined>();
  let app: ReturnType<typeof import("./app.ts")["createApp"]>;

  beforeAll(async () => {
    for (const [key, value] of Object.entries(TEST_ENV_DEFAULTS)) {
      savedEnv.set(key, process.env[key]);
      process.env[key] = value;
    }

    const { createApp } = await import("./app.ts");
    app = createApp();
  });

  afterAll(() => {
    for (const [key, value] of savedEnv) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("serves canonical /v1/* domain routes without Deprecation or Link headers", async () => {
    const authRes = await request(app)
      .post("/v1/auth/login")
      .set("Fly-Client-IP", "198.51.100.1")
      .send({});
    expect(authRes.status).toBe(400);
    expect(authRes.headers.deprecation).toBeUndefined();
    expect(authRes.headers.link).toBeUndefined();

    for (const route of ["/v1/files", "/v1/reports", "/v1/dashboard/lipid_panel"]) {
      const res = await request(app).get(route);
      expect(res.status).toBe(401);
      expect(res.headers.deprecation).toBeUndefined();
      expect(res.headers.link).toBeUndefined();
    }
  });

  it("serves legacy unversioned aliases with Deprecation: true and successor-version Link header", async () => {
    const authRes = await request(app)
      .post("/auth/login")
      .set("Fly-Client-IP", "198.51.100.2")
      .send({});
    expect(authRes.status).toBe(400);
    expect(authRes.headers.deprecation).toBe("true");
    expect(authRes.headers.link).toBe('</v1/auth/login>; rel="successor-version"');

    const legacyGets: Array<[string, string]> = [
      ["/files?status=QUEUED", "/v1/files"],
      ["/reports", "/v1/reports"],
      ["/dashboard/lipid_panel", "/v1/dashboard/lipid_panel"],
    ];

    for (const [legacyPath, expectedSuccessor] of legacyGets) {
      const res = await request(app).get(legacyPath);
      expect(res.status).toBe(401);
      expect(res.headers.deprecation).toBe("true");
      expect(res.headers.link).toBe(`<${expectedSuccessor}>; rel="successor-version"`);
    }
  });

  it("keeps operational and contract endpoints unversioned at root without deprecation headers", async () => {
    for (const rootPath of ["/health/live", "/openapi.json", "/asyncapi.json", "/docs/"]) {
      const res = await request(app).get(rootPath);
      expect(res.status).toBe(200);
      expect(res.headers.deprecation).toBeUndefined();
      expect(res.headers.link).toBeUndefined();
    }
  });

  it("shares strict auth rate-limit buckets across /v1/auth/* and legacy /auth/*", async () => {
    const ip = "198.51.100.10";

    const first = await request(app).post("/v1/auth/login").set("Fly-Client-IP", ip).send({});
    expect(first.status).toBe(400);

    const second = await request(app).post("/auth/login").set("Fly-Client-IP", ip).send({});
    expect(second.status).toBe(400);
    expect(second.headers.deprecation).toBe("true");

    const third = await request(app).post("/v1/auth/login").set("Fly-Client-IP", ip).send({});
    expect(third.status).toBe(429);
  });

  it("shares session auth rate-limit buckets across /v1/auth/* and legacy /auth/*", async () => {
    const ip = "198.51.100.11";

    const first = await request(app).post("/v1/auth/refresh").set("Fly-Client-IP", ip).send();
    expect(first.status).toBe(401);

    const second = await request(app).post("/auth/refresh").set("Fly-Client-IP", ip).send();
    expect(second.status).toBe(401);
    expect(second.headers.deprecation).toBe("true");

    const third = await request(app).post("/auth/refresh").set("Fly-Client-IP", ip).send();
    expect(third.status).toBe(429);
  });
});
