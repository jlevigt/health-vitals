import {
  DASHBOARD_CATEGORIES,
  type DashboardCategory,
  ErrorCode,
  type FileListItem,
  type TrendSeries,
} from "@health-vitals/contracts";
import { delay, HttpResponse, http } from "msw";

const API_URL = "http://localhost:3000";
const MOCK_USER = { id: "user-1", name: "Mock User", email: "mock@example.com" };
const MOCK_LOGGED_OUT_KEY = "hv_mock_logged_out";

let mockSignedOut = false;

function isMockSignedOut(): boolean {
  if (mockSignedOut) {
    return true;
  }
  try {
    return (
      typeof sessionStorage !== "undefined" && sessionStorage.getItem(MOCK_LOGGED_OUT_KEY) === "1"
    );
  } catch {
    return false;
  }
}

function setMockSignedOut(value: boolean): void {
  mockSignedOut = value;
  try {
    if (typeof sessionStorage === "undefined") {
      return;
    }
    if (value) {
      sessionStorage.setItem(MOCK_LOGGED_OUT_KEY, "1");
    } else {
      sessionStorage.removeItem(MOCK_LOGGED_OUT_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

let mockFiles: FileListItem[] = [
  {
    id: "file-1",
    filename: "Exame_Perfil_Lipidico_Nov_2026.pdf",
    status: "SUCCEEDED",
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    processed_at: new Date(Date.now() - 1000 * 60 * 60 * 4.9).toISOString(),
  },
  {
    id: "file-2",
    filename: "Hemograma_Glicemia_Out_2026.pdf",
    status: "PROCESSING",
    created_at: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    processed_at: null,
  },
  {
    id: "file-3",
    filename: "Funcao_Renal_Fleury_Set_2026.pdf",
    status: "SUCCEEDED",
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 18).toISOString(),
    processed_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 18 + 60000).toISOString(),
  },
  {
    id: "file-4",
    filename: "Laudo_Digitalizado_Baixa_Qualidade.pdf",
    status: "FAILED_TERMINAL",
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 32).toISOString(),
    processed_at: null,
  },
];

const REPORT_OBSERVATION_SPECS = [
  { canonical_name: "total_cholesterol", name: "Total Cholesterol" },
  { canonical_name: "ldl_cholesterol", name: "LDL Cholesterol" },
  { canonical_name: "hdl_cholesterol", name: "HDL Cholesterol" },
  { canonical_name: "triglycerides", name: "Triglycerides" },
  { canonical_name: "non_hdl_cholesterol", name: "Non-HDL Cholesterol" },
  { canonical_name: "fasting_glucose", name: "Fasting Glucose" },
  { canonical_name: "hba1c", name: "HbA1c" },
  { canonical_name: "insulin", name: "Insulin" },
  { canonical_name: "creatinine", name: "Creatinine" },
  { canonical_name: "estimated_gfr", name: "Estimated GFR" },
  { canonical_name: "urea", name: "Urea" },
  { canonical_name: "uric_acid", name: "Uric Acid" },
  { canonical_name: "ast", name: "AST (SGOT)" },
  { canonical_name: "alt", name: "ALT (SGPT)" },
  { canonical_name: "hemoglobin", name: "Hemoglobin" },
] as const;

const MOCK_DRAWS = [
  {
    date: "2024-05-10",
    report_id: "report-4",
    lab_name: "Quest Diagnostics",
    file_name: "Lab_Report_2024_05.pdf",
  },
  {
    date: "2025-05-04",
    report_id: "report-3",
    lab_name: "Fleury Medicina",
    file_name: "Exame_Anual_Mai_2025.pdf",
  },
  {
    date: "2025-11-10",
    report_id: "report-2",
    lab_name: "Fleury Medicina",
    file_name: "Checkup_Nov_2025.pdf",
  },
  {
    date: "2026-05-18",
    report_id: "report-1",
    lab_name: "Quest Diagnostics",
    file_name: "Lab_Report_2026_05.pdf",
  },
  {
    date: "2026-11-14",
    report_id: "report-0",
    lab_name: "Fleury Medicina",
    file_name: "Exame_Perfil_Lipidico_Nov_2026.pdf",
  },
] as const;

interface MockMetricConfig {
  canonical_name: string;
  unit: string;
  low: number;
  high: number;
  loinc_code: string;
  raw_name: string;
  values: readonly [number, number, number, number, number];
}

const MOCK_CATEGORY_SERIES: Readonly<Record<string, readonly MockMetricConfig[]>> = {
  lipid_panel: [
    {
      canonical_name: "total_cholesterol",
      unit: "mg/dL",
      low: 125,
      high: 200,
      loinc_code: "2093-3",
      raw_name: "Colesterol Total",
      values: [176, 182, 188, 194, 196],
    },
    {
      canonical_name: "ldl_cholesterol",
      unit: "mg/dL",
      low: 0,
      high: 100,
      loinc_code: "13457-7",
      raw_name: "Colesterol LDL",
      values: [86, 91, 95, 108, 118],
    },
    {
      canonical_name: "hdl_cholesterol",
      unit: "mg/dL",
      low: 40,
      high: 60,
      loinc_code: "2085-9",
      raw_name: "Colesterol HDL",
      values: [48, 51, 52, 54, 56],
    },
    {
      canonical_name: "triglycerides",
      unit: "mg/dL",
      low: 0,
      high: 150,
      loinc_code: "2571-8",
      raw_name: "Triglicerídeos",
      values: [118, 129, 142, 155, 168],
    },
    {
      canonical_name: "non_hdl_cholesterol",
      unit: "mg/dL",
      low: 0,
      high: 130,
      loinc_code: "43396-1",
      raw_name: "Colesterol Não-HDL",
      values: [112, 118, 124, 128, 129],
    },
  ],
  glucose_metabolism: [
    {
      canonical_name: "fasting_glucose",
      unit: "mg/dL",
      low: 70,
      high: 99,
      loinc_code: "1558-6",
      raw_name: "Glicemia em Jejum",
      values: [86, 89, 92, 90, 94],
    },
    {
      canonical_name: "hba1c",
      unit: "%",
      low: 4.0,
      high: 5.6,
      loinc_code: "4548-4",
      raw_name: "Hemoglobina Glicada",
      values: [5.2, 5.3, 5.5, 5.6, 5.8],
    },
    {
      canonical_name: "insulin",
      unit: "uIU/mL",
      low: 2.6,
      high: 24.9,
      loinc_code: "20448-7",
      raw_name: "Insulina",
      values: [6.4, 7.1, 7.8, 8.2, 8.9],
    },
    {
      canonical_name: "estimated_average_glucose",
      unit: "mg/dL",
      low: 70,
      high: 126,
      loinc_code: "27353-2",
      raw_name: "Glicemia Média Estimada",
      values: [103, 105, 111, 114, 119],
    },
  ],
  renal_function: [
    {
      canonical_name: "creatinine",
      unit: "mg/dL",
      low: 0.7,
      high: 1.3,
      loinc_code: "2160-0",
      raw_name: "Creatinina",
      values: [0.92, 0.95, 0.94, 0.97, 0.96],
    },
    {
      canonical_name: "estimated_gfr",
      unit: "mL/min/1.73m²",
      low: 90,
      high: 120,
      loinc_code: "62238-1",
      raw_name: "TFG Estimada",
      values: [104, 103, 102, 101, 101],
    },
    {
      canonical_name: "urea",
      unit: "mg/dL",
      low: 7,
      high: 20,
      loinc_code: "3094-0",
      raw_name: "Ureia",
      values: [13, 14, 15, 14, 15],
    },
    {
      canonical_name: "uric_acid",
      unit: "mg/dL",
      low: 3.4,
      high: 7.0,
      loinc_code: "3084-1",
      raw_name: "Ácido Úrico",
      values: [5.0, 5.2, 5.4, 5.3, 5.6],
    },
    {
      canonical_name: "albumin",
      unit: "g/dL",
      low: 3.4,
      high: 5.4,
      loinc_code: "1751-7",
      raw_name: "Albumina",
      values: [4.3, 4.4, 4.4, 4.5, 4.4],
    },
  ],
  liver_function: [
    {
      canonical_name: "ast",
      unit: "U/L",
      low: 10,
      high: 40,
      loinc_code: "1920-8",
      raw_name: "TGO (AST)",
      values: [22, 24, 23, 27, 29],
    },
    {
      canonical_name: "alt",
      unit: "U/L",
      low: 7,
      high: 40,
      loinc_code: "1742-6",
      raw_name: "TGP (ALT)",
      values: [25, 29, 34, 39, 44],
    },
    {
      canonical_name: "ggt",
      unit: "U/L",
      low: 8,
      high: 61,
      loinc_code: "2324-2",
      raw_name: "GGT",
      values: [24, 26, 28, 30, 32],
    },
    {
      canonical_name: "total_bilirubin",
      unit: "mg/dL",
      low: 0.2,
      high: 1.2,
      loinc_code: "1975-2",
      raw_name: "Bilirrubina Total",
      values: [0.6, 0.7, 0.6, 0.7, 0.7],
    },
  ],
  hematology: [
    {
      canonical_name: "hemoglobin",
      unit: "g/dL",
      low: 13.5,
      high: 17.5,
      loinc_code: "718-7",
      raw_name: "Hemoglobina",
      values: [14.6, 14.4, 14.5, 14.3, 14.7],
    },
    {
      canonical_name: "hematocrit",
      unit: "%",
      low: 41,
      high: 50,
      loinc_code: "4544-3",
      raw_name: "Hematócrito",
      values: [43.2, 42.8, 43.5, 43.1, 44.0],
    },
    {
      canonical_name: "platelets",
      unit: "/mm³",
      low: 150000,
      high: 450000,
      loinc_code: "777-3",
      raw_name: "Plaquetas",
      values: [238000, 245000, 241000, 252000, 248000],
    },
    {
      canonical_name: "ferritin",
      unit: "ng/mL",
      low: 30,
      high: 400,
      loinc_code: "2276-4",
      raw_name: "Ferritina",
      values: [112, 108, 96, 102, 118],
    },
  ],
};

function getMockMetricConfigMap(): Map<string, MockMetricConfig> {
  const map = new Map<string, MockMetricConfig>();
  for (const configs of Object.values(MOCK_CATEGORY_SERIES)) {
    for (const config of configs) {
      map.set(config.canonical_name, config);
    }
  }
  return map;
}

function formatMockObservationValue(raw: number, sample: number): string {
  const hasDecimals = !Number.isInteger(sample);
  const decimals = hasDecimals ? (sample.toString().split(".")[1]?.length ?? 1) : 0;
  return decimals > 0 ? raw.toFixed(decimals) : String(Math.round(raw));
}

function buildMockObservationsForReport(reportId: string) {
  const configMap = getMockMetricConfigMap();
  const drawIndex = MOCK_DRAWS.findIndex((draw) => draw.report_id === reportId);
  const numericReportIndex = Number(reportId.replace("report-", ""));
  const historicalIndex =
    Number.isFinite(numericReportIndex) && numericReportIndex >= MOCK_DRAWS.length
      ? numericReportIndex
      : 0;

  return REPORT_OBSERVATION_SPECS.map((spec, i) => {
    const config = configMap.get(spec.canonical_name);
    if (!config) {
      throw new Error(`Missing mock config for ${spec.canonical_name}`);
    }

    let numericValue: number;
    if (drawIndex >= 0) {
      numericValue = config.values[drawIndex];
    } else {
      const baseValue = config.values[historicalIndex % config.values.length];
      const deltaFactor = (((historicalIndex + i) % 5) - 2) * 0.03;
      numericValue = Math.max(config.low * 0.85, baseValue * (1 + deltaFactor));
    }

    const formattedValue = formatMockObservationValue(numericValue, config.values[0]);
    const finalNumeric = Number(formattedValue);
    let interpretation: "Normal" | "High" | "Low" = "Normal";
    if (finalNumeric > config.high) {
      interpretation = "High";
    } else if (finalNumeric < config.low) {
      interpretation = "Low";
    }

    return {
      id: `${reportId}-obs-${i + 1}`,
      name: spec.name,
      value: formattedValue,
      unit: config.unit,
      reference_low: config.low,
      reference_high: config.high,
      status: "final",
      interpretation,
    };
  });
}

function buildCategorySeries(category: string): TrendSeries[] {
  const configs = MOCK_CATEGORY_SERIES[category] ?? [];
  return configs.map((config) => ({
    canonical_name: config.canonical_name,
    unit: config.unit,
    category,
    loinc_code: config.loinc_code,
    raw_name: config.raw_name,
    points: MOCK_DRAWS.map((draw, idx) => ({
      date: draw.date,
      value: config.values[idx],
      reference_low: config.low,
      reference_high: config.high,
      report_id: draw.report_id,
      lab_name: draw.lab_name,
      file_name: draw.file_name,
    })),
  }));
}

const VALID_DASHBOARD_CATEGORIES = new Set<string>(DASHBOARD_CATEGORIES);

const mockTrendData = (category: string) => {
  if (category === "all") {
    const series = Object.keys(MOCK_CATEGORY_SERIES).flatMap((cat) => buildCategorySeries(cat));
    return { category, series };
  }
  return {
    category,
    series: buildCategorySeries(category),
  };
};

export const handlers = [
  // Reports Handlers
  http.get(`${API_URL}/v1/reports`, async () => {
    await delay(500);
    const linkedReports = MOCK_DRAWS.map((draw) => ({
      id: draw.report_id,
      fileName: draw.file_name,
      date: draw.date,
      lab_name: draw.lab_name,
      observationsCount: 15,
    }));
    const historicalReports = Array.from({ length: 20 }).map((_, i) => ({
      id: `report-${i + 5}`,
      fileName: `Lab_Report_${2023 - Math.floor(i / 12)}_${(i % 12) + 1}.pdf`,
      date: `2023-${String((i % 12) + 1).padStart(2, "0")}-15`,
      lab_name: "Quest Diagnostics",
      observationsCount: 15,
    }));
    return HttpResponse.json([...linkedReports, ...historicalReports]);
  }),

  http.get(`${API_URL}/v1/reports/:id/observations`, async ({ params }) => {
    await delay(300);
    const reportId = String(params.id);
    return HttpResponse.json(buildMockObservationsForReport(reportId));
  }),

  // Files Handlers
  http.get(`${API_URL}/v1/files`, async () => {
    await delay(300);
    return HttpResponse.json({
      files: mockFiles,
      next_cursor: null,
      has_more: false,
    });
  }),

  http.post(`${API_URL}/v1/files/uploads`, async ({ request }) => {
    await delay(250);
    const body = (await request.json()) as {
      files?: Array<{ original_filename: string }>;
    };
    const requested = body.files ?? [];
    const created = requested.map((entry, idx) => {
      const id = `mock-file-${Date.now()}-${idx}`;
      mockFiles = [
        {
          id,
          filename: entry.original_filename,
          status: "CREATED",
          created_at: new Date().toISOString(),
          processed_at: null,
        },
        ...mockFiles,
      ];
      return {
        file_id: id,
        upload_url: `${API_URL}/mock-s3-upload/${idx}`,
        expires_at: new Date(Date.now() + 900_000).toISOString(),
      };
    });
    return HttpResponse.json({ files: created });
  }),

  http.put(`${API_URL}/mock-s3-upload/:idx`, async () => {
    await delay(300);
    return new HttpResponse(null, { status: 200 });
  }),

  http.post(`${API_URL}/v1/files/:fileId/upload-complete`, async ({ params }) => {
    await delay(200);
    const fileId = String(params.fileId);
    mockFiles = mockFiles.map((file) =>
      file.id === fileId ? { ...file, status: "QUEUED" } : file,
    );
    return HttpResponse.json({
      file_id: fileId,
      status: "QUEUED",
    });
  }),

  http.delete(`${API_URL}/v1/files/:fileId`, async ({ params }) => {
    await delay(250);
    const fileId = String(params.fileId);
    mockFiles = mockFiles.filter((file) => file.id !== fileId);
    return HttpResponse.json({
      file_id: fileId,
      deleted: true,
    });
  }),

  http.post(`${API_URL}/v1/files/bulk-delete`, async ({ request }) => {
    await delay(250);
    const body = (await request.json()) as { file_ids?: string[] };
    const fileIds = body.file_ids ?? [];
    const existingIds = new Set(mockFiles.map((file) => file.id));
    const deletedIds = fileIds.filter((id) => existingIds.has(id));
    const notFoundIds = fileIds.filter((id) => !existingIds.has(id));
    const deletedSet = new Set(deletedIds);
    mockFiles = mockFiles.filter((file) => !deletedSet.has(file.id));
    return HttpResponse.json({
      deleted_ids: deletedIds,
      not_found_ids: notFoundIds,
    });
  }),

  http.post(`${API_URL}/v1/files/reprocess`, async ({ request }) => {
    await delay(250);
    const body = (await request.json()) as { file_ids?: string[] };
    const fileIds = body.file_ids ?? [];
    const skippedIds: string[] = [];
    const queuedIds: string[] = [];
    const fileById = new Map(mockFiles.map((file) => [file.id, file]));

    for (const id of fileIds) {
      const target = fileById.get(id);
      if (
        !target ||
        target.status === "PROCESSING" ||
        target.status === "QUEUED" ||
        target.status === "CREATED"
      ) {
        skippedIds.push(id);
      } else {
        queuedIds.push(id);
      }
    }

    const queuedSet = new Set(queuedIds);
    mockFiles = mockFiles.map((file) =>
      queuedSet.has(file.id) ? { ...file, status: "QUEUED", processed_at: null } : file,
    );

    return HttpResponse.json({
      queued_ids: queuedIds,
      skipped_ids: skippedIds,
    });
  }),

  http.post(`${API_URL}/v1/reports/upload`, async () => {
    await delay(2000); // Simulate large file processing
    return HttpResponse.json({
      id: "report-new",
      status: "processed",
    });
  }),

  // Auth Handlers
  http.post(`${API_URL}/v1/auth/login`, async ({ request }) => {
    await delay(350);
    const body = (await request.json()) as { email?: string; password?: string };
    const email = (body.email ?? "").trim();
    const password = body.password ?? "";
    if (password === "wrongpass" || email.toLowerCase().includes("invalid")) {
      return HttpResponse.json(
        { code: ErrorCode.INVALID_CREDENTIALS, message: "Invalid email or password" },
        { status: 401 },
      );
    }
    setMockSignedOut(false);
    return HttpResponse.json({
      accessToken: "mock-access-token",
      user: { ...MOCK_USER, email: email || MOCK_USER.email },
    });
  }),

  http.post(`${API_URL}/v1/auth/logout`, async () => {
    await delay(150);
    setMockSignedOut(true);
    return HttpResponse.json({ message: "Signed out" });
  }),

  http.post(`${API_URL}/v1/auth/refresh`, async () => {
    if (isMockSignedOut()) {
      return HttpResponse.json(
        { code: ErrorCode.SESSION_EXPIRED, message: "Session expired" },
        { status: 401 },
      );
    }
    return HttpResponse.json({
      accessToken: "mock-new-access-token",
      user: MOCK_USER,
    });
  }),

  // New Dashboards
  http.get(`${API_URL}/v1/dashboard/:category`, async ({ params }) => {
    await delay(400);
    const category = String(params.category) as DashboardCategory;

    if (VALID_DASHBOARD_CATEGORIES.has(category)) {
      return HttpResponse.json(mockTrendData(category));
    }

    return HttpResponse.json(
      { code: ErrorCode.NOT_FOUND, message: "Dashboard category not found" },
      { status: 404 },
    );
  }),

  // Legacy/Default Register for simplicity
  http.post(`${API_URL}/v1/auth/register`, async () => {
    await delay(350);
    setMockSignedOut(false);
    return HttpResponse.json({
      accessToken: "mock-access-token",
      user: MOCK_USER,
    });
  }),

  http.post(`${API_URL}/v1/auth/password/recovery/request`, async () => {
    await delay(400);
    return HttpResponse.json({
      message: "If an account exists with that email, a recovery link has been sent.",
    });
  }),

  http.post(`${API_URL}/v1/auth/password/reset`, async () => {
    await delay(400);
    return HttpResponse.json({
      message: "Password reset successfully.",
    });
  }),
];
