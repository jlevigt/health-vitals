import { check, sleep } from "k6";
import exec from "k6/execution";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";

const API_URL = __ENV.API_URL || "http://127.0.0.1:3200";
const MANIFEST_PATH = __ENV.MANIFEST_PATH || "../results/seed-manifest.json";
const MAX_LOGIN_VUS = Number(__ENV.AUTH_MAX_VUS || 12);
const REFRESH_VUS = Number(__ENV.AUTH_REFRESH_VUS || 6);
const REGISTER_VUS = Number(__ENV.AUTH_REGISTER_VUS || 4);

const manifest = JSON.parse(open(MANIFEST_PATH));

const loginDuration = new Trend("login_duration_ms", true);
const refreshDuration = new Trend("refresh_duration_ms", true);
const registerDuration = new Trend("register_duration_ms", true);
const authErrors = new Counter("auth_errors");

// Per-VU rotating refresh cookie so concurrent VUs never collide on the same session
let vuRefreshCookie = null;

export const options = {
  scenarios: {
    login_saturation: {
      executor: "ramping-vus",
      exec: "loginFlow",
      startVUs: 2,
      stages: [
        { duration: "10s", target: 2 },
        { duration: "10s", target: 4 },
        { duration: "10s", target: Math.min(8, MAX_LOGIN_VUS) },
        { duration: "12s", target: MAX_LOGIN_VUS },
        { duration: "3s", target: 0 },
      ],
      gracefulRampDown: "5s",
    },
    refresh_rotation: {
      executor: "constant-vus",
      exec: "refreshFlow",
      vus: Math.min(REFRESH_VUS, manifest.authUsers.length),
      duration: "15s",
      startTime: "47s",
    },
    register_burst: {
      executor: "constant-vus",
      exec: "registerFlow",
      vus: REGISTER_VUS,
      duration: "12s",
      startTime: "64s",
    },
  },
  thresholds: {
    // Allow high latency under deliberate Argon2id saturation while flagging unexpected crashes
    http_req_failed: ["rate<0.25"],
  },
};

export function loginFlow() {
  const user = manifest.authUsers[(__VU - 1) % manifest.authUsers.length];
  const res = http.post(
    `${API_URL}/v1/auth/login`,
    JSON.stringify({ email: user.email, password: user.password }),
    {
      headers: { "Content-Type": "application/json" },
      tags: { endpoint: "auth_login" },
      timeout: "15s",
    },
  );

  loginDuration.add(res.timings.duration);
  const ok = check(res, {
    "login status 200": (r) => r.status === 200,
    "login returns accessToken": (r) => {
      if (r.status !== 200) return false;
      try {
        return Boolean(r.json("accessToken"));
      } catch {
        return false;
      }
    },
  });
  if (!ok) {
    authErrors.add(1);
  }
  sleep(0.05);
}

export function refreshFlow() {
  const userIdx = (exec.vu.idInTest - 1) % manifest.authUsers.length;
  if (!vuRefreshCookie) {
    vuRefreshCookie = manifest.authUsers[userIdx].refreshCookie;
  }

  const res = http.post(`${API_URL}/v1/auth/refresh`, null, {
    headers: { Cookie: vuRefreshCookie },
    jar: new http.CookieJar(),
    tags: { endpoint: "auth_refresh" },
    timeout: "15s",
  });

  refreshDuration.add(res.timings.duration);
  const setCookie = res.headers["Set-Cookie"] || res.headers["set-cookie"];
  if (res.status === 200 && setCookie) {
    const firstHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    const pair = String(firstHeader).split(";")[0];
    if (pair?.startsWith("refreshToken=")) {
      vuRefreshCookie = pair;
    }
  }

  const ok = check(res, {
    "refresh status 200": (r) => r.status === 200,
  });
  if (!ok) {
    authErrors.add(1);
  }
  sleep(0.05);
}

export function registerFlow() {
  const email = `loadtest_${manifest.runId}_reg_${__VU}_${__ITER}@binderlex.com`;
  const res = http.post(
    `${API_URL}/v1/auth/register`,
    JSON.stringify({ email, password: "LoadTestPassword123!" }),
    {
      headers: { "Content-Type": "application/json" },
      tags: { endpoint: "auth_register" },
      timeout: "15s",
    },
  );

  registerDuration.add(res.timings.duration);
  const ok = check(res, {
    "register status 201": (r) => r.status === 201,
  });
  if (!ok) {
    authErrors.add(1);
  }
  sleep(0.05);
}

// biome-ignore lint/style/noDefaultExport: k6 requires a default export even when scenarios specify exec functions
export default function () {
  loginFlow();
}
