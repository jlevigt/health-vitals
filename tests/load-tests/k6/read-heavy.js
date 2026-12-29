import { check } from "k6";
import http from "k6/http";
import { Trend } from "k6/metrics";

const API_URL = __ENV.API_URL || "http://127.0.0.1:3200";
const MANIFEST_PATH = __ENV.MANIFEST_PATH || "../results/seed-manifest.json";
const PEAK_RPS = Number(__ENV.READ_PEAK_RPS || 200);

const manifest = JSON.parse(open(MANIFEST_PATH));

const dashboardMs = new Trend("dashboard_ms", true);
const reportsMs = new Trend("reports_ms", true);
const observationsMs = new Trend("observations_ms", true);
const filesMs = new Trend("files_ms", true);

export const options = {
  scenarios: {
    read_heavy_ramp: {
      executor: "ramping-arrival-rate",
      startRate: 10,
      timeUnit: "1s",
      preAllocatedVUs: 30,
      maxVUs: 120,
      stages: [
        { duration: "10s", target: 25 },
        { duration: "12s", target: 75 },
        { duration: "12s", target: Math.min(150, PEAK_RPS) },
        { duration: "14s", target: PEAK_RPS },
        { duration: "5s", target: 10 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.02"],
    dashboard_ms: ["p(95)<500"],
    reports_ms: ["p(95)<500"],
    observations_ms: ["p(95)<500"],
    files_ms: ["p(95)<500"],
  },
};

// biome-ignore lint/style/noDefaultExport: k6 requires a default-exported VU entry function
export default function () {
  const user = manifest.readUsers[(__VU + __ITER) % manifest.readUsers.length];
  const headers = { Authorization: `Bearer ${user.accessToken}` };
  const roll = (__VU * 31 + __ITER * 17) % 100;

  if (roll < 40) {
    const category = manifest.categories[__ITER % manifest.categories.length];
    const res = http.get(`${API_URL}/v1/dashboard/${category}`, {
      headers,
      tags: { endpoint: "dashboard" },
    });
    dashboardMs.add(res.timings.duration);
    check(res, { "dashboard 200": (r) => r.status === 200 });
    return;
  }

  if (roll < 65) {
    const res = http.get(`${API_URL}/v1/reports`, {
      headers,
      tags: { endpoint: "reports" },
    });
    reportsMs.add(res.timings.duration);
    check(res, { "reports 200": (r) => r.status === 200 });
    return;
  }

  if (roll < 85) {
    const reportId = user.reportIds[__ITER % user.reportIds.length];
    const res = http.get(`${API_URL}/v1/reports/${reportId}/observations`, {
      headers,
      tags: { endpoint: "observations" },
    });
    observationsMs.add(res.timings.duration);
    check(res, { "observations 200": (r) => r.status === 200 });
    return;
  }

  const res = http.get(`${API_URL}/v1/files`, {
    headers,
    tags: { endpoint: "files" },
  });
  filesMs.add(res.timings.duration);
  check(res, { "files 200": (r) => r.status === 200 });
}
