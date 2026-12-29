import { check } from "k6";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";

const API_URL = __ENV.API_URL || "http://127.0.0.1:3200";
const MANIFEST_PATH = __ENV.MANIFEST_PATH || "../results/seed-manifest.json";
const PDF_PATH = __ENV.PDF_PATH || "../results/sample-lab-report.pdf";
const BURST_RATE = Number(__ENV.UPLOAD_BURST_RPS || 3);
const BURST_DURATION = __ENV.UPLOAD_BURST_DURATION || "12s";

const manifest = JSON.parse(open(MANIFEST_PATH));
const pdfBytes = open(PDF_PATH, "b");

const requestUploadMs = new Trend("request_upload_ms", true);
const minioPutMs = new Trend("minio_put_ms", true);
const confirmUploadMs = new Trend("confirm_upload_ms", true);
const uploadsEnqueued = new Counter("uploads_enqueued");

export const options = {
  scenarios: {
    upload_burst: {
      executor: "constant-arrival-rate",
      rate: BURST_RATE,
      timeUnit: "1s",
      duration: BURST_DURATION,
      preAllocatedVUs: 10,
      maxVUs: 30,
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.02"],
    request_upload_ms: ["p(95)<500"],
    confirm_upload_ms: ["p(95)<500"],
  },
};

// biome-ignore lint/style/noDefaultExport: k6 requires a default-exported VU entry function
export default function () {
  const user = manifest.uploadUsers[(__VU + __ITER) % manifest.uploadUsers.length];
  const authHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${user.accessToken}`,
  };

  // 1. Request presigned S3 upload URL
  const reqRes = http.post(
    `${API_URL}/v1/files/uploads`,
    JSON.stringify({
      files: [
        {
          original_filename: `loadtest_exam_${__VU}_${__ITER}.pdf`,
          size_bytes: pdfBytes.byteLength,
          content_type: "application/pdf",
        },
      ],
    }),
    { headers: authHeaders, tags: { endpoint: "request_upload" } },
  );
  requestUploadMs.add(reqRes.timings.duration);

  const reqOk = check(reqRes, { "request upload 201": (r) => r.status === 201 });
  if (!reqOk) {
    return;
  }

  const parsed = reqRes.json();
  const fileEntry = parsed?.files?.[0];
  if (!fileEntry?.file_id || !fileEntry?.upload_url) {
    return;
  }

  // 2. Direct binary PUT to MinIO via presigned URL
  const putRes = http.put(fileEntry.upload_url, pdfBytes, {
    headers: { "Content-Type": "application/pdf" },
    tags: { endpoint: "minio_put" },
  });
  minioPutMs.add(putRes.timings.duration);

  const putOk = check(putRes, { "minio put 200": (r) => r.status >= 200 && r.status < 300 });
  if (!putOk) {
    return;
  }

  // 3. Confirm upload (locks DB row + publishes job to RabbitMQ file_processing)
  const confirmRes = http.post(
    `${API_URL}/v1/files/${fileEntry.file_id}/upload-complete`,
    JSON.stringify({}),
    { headers: authHeaders, tags: { endpoint: "confirm_upload" } },
  );
  confirmUploadMs.add(confirmRes.timings.duration);

  const confirmOk = check(confirmRes, {
    "confirm upload 200": (r) => r.status === 200,
    "status QUEUED": (r) => {
      if (r.status !== 200) return false;
      try {
        return r.json("status") === "QUEUED";
      } catch {
        return false;
      }
    },
  });
  if (confirmOk) {
    uploadsEnqueued.add(1);
  }
}
