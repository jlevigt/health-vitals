import { z } from "zod";

/**
 * A single data point in a trend series
 */
export const trendPointSchema = z.object({
  date: z.string(), // YYYY-MM-DD
  value: z.number(),
  reference_low: z.number().nullable(),
  reference_high: z.number().nullable(),
  report_id: z.string().optional(),
  lab_name: z.string().nullable().optional(),
  file_name: z.string().optional(),
});

export type TrendPoint = z.infer<typeof trendPointSchema>;

/**
 * A named series of data points (e.g. "Glucose")
 */
export const trendSeriesSchema = z.object({
  canonical_name: z.string(),
  unit: z.string(),
  category: z.string().optional(),
  loinc_code: z.string().nullable().optional(),
  raw_name: z.string().nullable().optional(),
  points: z.array(trendPointSchema),
});

export type TrendSeries = z.infer<typeof trendSeriesSchema>;

/**
 * Supported clinical dashboard categories (`"all"` aggregates all extracted categories)
 */
export const DASHBOARD_CATEGORIES = [
  "all",
  "lipid_panel",
  "glucose_metabolism",
  "renal_function",
  "liver_function",
  "hematology",
  "hormones",
  "blood_pressure",
  "other",
] as const;

export const dashboardCategorySchema = z.enum(DASHBOARD_CATEGORIES);

export type DashboardCategory = z.infer<typeof dashboardCategorySchema>;

/**
 * Response for GET /dashboard/:category
 */
export const dashboardResponseSchema = z.object({
  category: z.string(),
  series: z.array(trendSeriesSchema),
});

export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
