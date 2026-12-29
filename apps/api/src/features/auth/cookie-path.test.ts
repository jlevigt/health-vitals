import { describe, expect, it, mock } from "bun:test";
import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { AuthenticateUserController } from "./login/controller.ts";
import type { AuthenticateUserService } from "./login/service.ts";
import { LogoutController } from "./logout/controller.ts";
import type { LogoutService } from "./logout/service.ts";
import { RefreshTokenController } from "./refresh/controller.ts";
import type { RefreshTokenService } from "./refresh/service.ts";

function getSetCookieHeaders(res: request.Response): string[] {
  const raw = res.headers["set-cookie"] as string[] | string | undefined;
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

describe("auth refresh cookie path", () => {
  it("scopes refreshToken cookie to Path=/v1/auth on login", async () => {
    const loginService = {
      execute: mock(async () => ({
        user: { id: "user-1", email: "patient@example.com" },
        accessToken: "jwt-access-1",
        refreshToken: "session-1.secret-1",
      })),
    } as unknown as AuthenticateUserService;

    const app = express();
    app.use(express.json());
    app.post("/v1/auth/login", new AuthenticateUserController(loginService).handle);

    const res = await request(app)
      .post("/v1/auth/login")
      .send({ email: "patient@example.com", password: "password123" });

    expect(res.status).toBe(200);
    const cookies = getSetCookieHeaders(res);
    const refreshCookie = cookies.find((c) => c.startsWith("refreshToken="));
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain("HttpOnly");
    expect(refreshCookie).toContain("SameSite=Strict");
    expect(refreshCookie).toContain("Path=/v1/auth");
    expect(refreshCookie).not.toContain("Path=/auth;");
  });

  it("scopes rotated refreshToken cookie to Path=/v1/auth on refresh", async () => {
    const refreshService = {
      execute: mock(async () => ({
        accessToken: "jwt-access-2",
        refreshToken: "session-1.secret-2",
      })),
    } as unknown as RefreshTokenService;

    const app = express();
    app.use(cookieParser());
    app.post("/v1/auth/refresh", new RefreshTokenController(refreshService).handle);

    const res = await request(app)
      .post("/v1/auth/refresh")
      .set("Cookie", "refreshToken=session-1.secret-1");

    expect(res.status).toBe(200);
    const cookies = getSetCookieHeaders(res);
    const refreshCookie = cookies.find((c) => c.startsWith("refreshToken="));
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain("HttpOnly");
    expect(refreshCookie).toContain("SameSite=Strict");
    expect(refreshCookie).toContain("Path=/v1/auth");
  });

  it("clears refreshToken cookie using Path=/v1/auth on logout", async () => {
    const logoutService = {
      execute: mock(async () => {}),
    } as unknown as LogoutService;

    const app = express();
    app.use(cookieParser());
    app.post("/v1/auth/logout", new LogoutController(logoutService).handle);

    const res = await request(app)
      .post("/v1/auth/logout")
      .set("Cookie", "refreshToken=session-1.secret-2");

    expect(res.status).toBe(200);
    const cookies = getSetCookieHeaders(res);
    const refreshCookie = cookies.find((c) => c.startsWith("refreshToken=;"));
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain("Path=/v1/auth");
  });
});
