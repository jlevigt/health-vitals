import { z } from "zod";
import { PaginationQuerySchema } from "./pagination.ts";

/**
 * Report summary in list
 */
export const reportSchema = z.object({
  id: z.string().uuid(),
  file_id: z.string().uuid(),
  fileName: z.string(),
  date: z.string(), // YYYY-MM-DD
  lab_name: z.string().nullable(),
  observationsCount: z.number(),
});

export type ReportDTO = z.infer<typeof reportSchema>;

/**
 * Single observation in a report
 */
export const observationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  value: z.string(),
  unit: z.string().nullable(),
  interpretation: z.string().nullable(),
  category: z.string(),
  reference_low: z.number().nullable(),
  reference_high: z.number().nullable(),
});

export type ObservationDTO = z.infer<typeof observationSchema>;

/**
 * Query params for listing reports
 */
export const ListReportsQuerySchema = PaginationQuerySchema;
export type ListReportsQuery = z.infer<typeof ListReportsQuerySchema>;

/**
 * Query params for listing observations in a report
 */
export const ListObservationsQuerySchema = PaginationQuerySchema;
export type ListObservationsQuery = z.infer<typeof ListObservationsQuerySchema>;

/**
 * Response for GET /reports
 */
export const listReportsResponseSchema = z.object({
  reports: z.array(reportSchema),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});
export type ListReportsResponse = z.infer<typeof listReportsResponseSchema>;

/**
 * Response for GET /reports/:id/observations
 */
export const listObservationsResponseSchema = z.object({
  observations: z.array(observationSchema),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});
export type ListObservationsResponse = z.infer<typeof listObservationsResponseSchema>;
