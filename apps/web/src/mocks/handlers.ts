import { ErrorCode } from "@health-vitals/contracts";
import { delay, HttpResponse, http } from "msw";

const API_URL = "http://localhost:3000";

const mockTrendData = (category: string) => {
  const dates = ["2023-01-10", "2023-03-15", "2023-06-20", "2023-09-05", "2023-11-20"];

  const seriesConfig: Record<string, { name: string; unit: string; low: number; high: number }> = {
    // Lipid Panel
    total_cholesterol: { name: "Total Cholesterol", unit: "mg/dL", low: 125, high: 200 },
    ldl_cholesterol: { name: "LDL Cholesterol", unit: "mg/dL", low: 0, high: 100 },
    hdl_cholesterol: { name: "HDL Cholesterol", unit: "mg/dL", low: 40, high: 60 },
    triglycerides: { name: "Triglycerides", unit: "mg/dL", low: 0, high: 150 },
    non_hdl_cholesterol: { name: "Non-HDL Cholesterol", unit: "mg/dL", low: 0, high: 130 },
    // Glucose Metabolism
    fasting_glucose: { name: "Fasting Glucose", unit: "mg/dL", low: 70, high: 99 },
    hba1c: { name: "HbA1c", unit: "%", low: 4.0, high: 5.6 },
    insulin: { name: "Insulin", unit: "uIU/mL", low: 2.6, high: 24.9 },
    estimated_average_glucose: { name: "Estimated Avg Glucose", unit: "mg/dL", low: 70, high: 126 },
    // Renal Function
    creatinine: { name: "Creatinine", unit: "mg/dL", low: 0.7, high: 1.3 },
    estimated_gfr: { name: "Estimated GFR", unit: "mL/min/1.73m²", low: 90, high: 120 },
    urea: { name: "Urea", unit: "mg/dL", low: 7, high: 20 },
    uric_acid: { name: "Uric Acid", unit: "mg/dL", low: 3.4, high: 7.0 },
    albumin: { name: "Albumin", unit: "g/dL", low: 3.4, high: 5.4 },
  };

  const getMetrics = (cat: string) => {
    switch (cat) {
      case "lipid_panel":
        return [
          "total_cholesterol",
          "ldl_cholesterol",
          "hdl_cholesterol",
          "triglycerides",
          "non_hdl_cholesterol",
        ];
      case "glucose_metabolism":
        return ["fasting_glucose", "hba1c", "insulin", "estimated_average_glucose"];
      case "renal_function":
        return ["creatinine", "estimated_gfr", "urea", "uric_acid", "albumin"];
      default:
        return [];
    }
  };

  return {
    category,
    series: getMetrics(category).map((key) => {
      const config = seriesConfig[key];
      return {
        canonical_name: key,
        unit: config.unit,
        points: dates.map((date, i) => {
          // Generate semi-random values around the range
          const base = (config.low + config.high) / 2;
          const variance = (config.high - config.low) * 0.4;
          const value = i === 2 ? config.high * 1.1 : base + (Math.random() - 0.5) * variance; // One point out of range

          return {
            date,
            value: parseFloat(value.toFixed(2)),
            reference_low: config.low,
            reference_high: config.high,
          };
        }),
      };
    }),
  };
};

export const handlers = [
  // Reports Handlers
  http.get(`${API_URL}/v1/reports`, async () => {
    await delay(500);
    // Generate 25 mock reports
    const reports = Array.from({ length: 25 }).map((_, i) => ({
      id: `report-${i + 1}`,
      fileName: `Lab_Report_${2023 - Math.floor(i / 12)}_${(i % 12) + 1}.pdf`,
      date: `2023-${String((i % 12) + 1).padStart(2, "0")}-15`,
      lab_name: "Quest Diagnostics",
      observationsCount: Math.floor(Math.random() * 20) + 5,
    }));
    return HttpResponse.json(reports);
  }),

  http.get(`${API_URL}/v1/reports/:id/observations`, async () => {
    await delay(300);
    const catalog = [
      { name: "Total Cholesterol", unit: "mg/dL", low: 125, high: 200 },
      { name: "HDL Cholesterol", unit: "mg/dL", low: 40, high: 60 },
      { name: "LDL Cholesterol", unit: "mg/dL", low: 0, high: 100 },
      { name: "Triglycerides", unit: "mg/dL", low: 0, high: 150 },
      { name: "Fasting Glucose", unit: "mg/dL", low: 70, high: 99 },
      { name: "Creatinine", unit: "mg/dL", low: 0.7, high: 1.3 },
    ];
    const observations = Array.from({ length: 15 }).map((_, i) => {
      const item = catalog[i % catalog.length];
      const isHigh = i % 5 === 2;
      const value = isHigh
        ? Number((item.high * 1.15).toFixed(1))
        : Number((((item.low + item.high) / 2) * (0.9 + (i % 3) * 0.08)).toFixed(1));
      return {
        id: `obs-${i + 1}`,
        name: item.name,
        value: String(value),
        unit: item.unit,
        reference_low: item.low,
        reference_high: item.high,
        status: "final",
        interpretation: isHigh ? "High" : "Normal",
      };
    });
    return HttpResponse.json(observations);
  }),

  // Files Handlers
  http.get(`${API_URL}/v1/files`, async () => {
    await delay(450);
    return HttpResponse.json({
      files: [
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
      ],
    });
  }),

  http.post(`${API_URL}/v1/files/uploads`, async ({ request }) => {
    await delay(300);
    const body = (await request.json()) as {
      files?: Array<{ original_filename: string }>;
    };
    const requested = body.files ?? [];
    return HttpResponse.json({
      files: requested.map((_, idx) => ({
        file_id: `mock-file-${Date.now()}-${idx}`,
        upload_url: `${API_URL}/mock-s3-upload/${idx}`,
        expires_at: new Date(Date.now() + 900_000).toISOString(),
      })),
    });
  }),

  http.put(`${API_URL}/mock-s3-upload/:idx`, async () => {
    await delay(400);
    return new HttpResponse(null, { status: 200 });
  }),

  http.post(`${API_URL}/v1/files/:fileId/upload-complete`, async ({ params }) => {
    await delay(250);
    return HttpResponse.json({
      file_id: String(params.fileId),
      status: "QUEUED",
    });
  }),

  http.delete(`${API_URL}/v1/files/:fileId`, async ({ params }) => {
    await delay(300);
    return HttpResponse.json({
      file_id: String(params.fileId),
      deleted: true,
    });
  }),

  http.post(`${API_URL}/v1/files/bulk-delete`, async ({ request }) => {
    await delay(300);
    const body = (await request.json()) as { file_ids?: string[] };
    const fileIds = body.file_ids ?? [];
    return HttpResponse.json({
      deleted_ids: fileIds,
      not_found_ids: [],
    });
  }),

  http.post(`${API_URL}/v1/files/reprocess`, async ({ request }) => {
    await delay(300);
    const body = (await request.json()) as { file_ids?: string[] };
    const fileIds = body.file_ids ?? [];
    const skippedIds = fileIds.filter((id) => id === "file-2");
    const queuedIds = fileIds.filter((id) => id !== "file-2");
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
  http.post(`${API_URL}/v1/auth/login`, async () => {
    await delay(500);
    return HttpResponse.json({
      accessToken: "mock-access-token",
      user: { id: "user-1", name: "Mock User", email: "mock@example.com" },
    });
  }),

  http.post(`${API_URL}/v1/auth/refresh`, async () => {
    return HttpResponse.json({
      accessToken: "mock-new-access-token",
    });
  }),

  // New Dashboards
  http.get(`${API_URL}/v1/dashboard/:category`, async ({ params }) => {
    await delay(600);
    const { category } = params;

    if (["lipid_panel", "glucose_metabolism", "renal_function"].includes(category as string)) {
      return HttpResponse.json(mockTrendData(category as string));
    }

    return HttpResponse.json(
      { code: ErrorCode.NOT_FOUND, message: "Dashboard category not found" },
      { status: 404 },
    );
  }),

  // Legacy/Default Login/Register for simplicity
  http.post(`${API_URL}/v1/auth/register`, async () => {
    await delay(500);
    return HttpResponse.json({
      accessToken: "mock-access-token",
      user: { id: "user-1", name: "Mock User", email: "mock@example.com" },
    });
  }),
];
