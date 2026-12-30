import {
  DEFAULT_PAGE_LIMIT,
  decodeCursor,
  ErrorCode,
  encodeCursor,
  type ListReportsQuery,
  type ListReportsResponse,
} from "@health-vitals/contracts";
import { AppError, type Database } from "@health-vitals/platform";
import { z } from "zod";

const ReportCursorSchema = z.object({
  created_at: z
    .string()
    .min(1)
    .refine((value) => Number.isFinite(Date.parse(value)), { message: "Invalid timestamp" }),
  id: z.string().uuid(),
});

interface ReportListRow {
  id: string;
  file_id: string;
  collection_date: Date | string;
  lab_name: string | null;
  file_name: string;
  observations_count: string;
  created_at?: Date;
  cursor_created_at?: string;
}

export class ListReportsService {
  constructor(private db: Database) {}

  async execute(userId: string, query: ListReportsQuery = {}): Promise<ListReportsResponse> {
    const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
    const cursorPayload = query.cursor ? decodeCursor(query.cursor, ReportCursorSchema) : null;
    if (query.cursor && !cursorPayload) {
      throw new AppError("Invalid pagination cursor", 400, ErrorCode.VALIDATION_ERROR);
    }

    const params: (string | number)[] = [userId];
    let cursorClause = "";
    if (cursorPayload) {
      params.push(cursorPayload.created_at, cursorPayload.id);
      const tsParam = params.length - 1;
      const idParam = params.length;
      cursorClause = `AND (r.created_at, r.id) < ($${tsParam}::timestamptz, $${idParam}::uuid)`;
    }

    params.push(limit + 1);
    const limitParam = params.length;

    const sql = `
      SELECT 
        r.id,
        r.file_id,
        r.collection_date,
        r.lab_name,
        r.created_at,
        to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
        f.original_filename as file_name,
        COUNT(o.id) as observations_count
      FROM reports r
      JOIN files f ON r.file_id = f.id
      LEFT JOIN observations o ON r.id = o.report_id
      WHERE f.user_id = $1
        ${cursorClause}
      GROUP BY r.id, f.original_filename
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT $${limitParam}
    `;

    const result = await this.db.query<ReportListRow>(sql, params);
    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow
        ? encodeCursor({
            created_at:
              lastRow.cursor_created_at ??
              (lastRow.created_at instanceof Date
                ? lastRow.created_at.toISOString()
                : String(lastRow.collection_date)),
            id: lastRow.id,
          })
        : null;

    return {
      reports: pageRows.map((row) => ({
        id: row.id,
        file_id: row.file_id,
        fileName: row.file_name,
        date:
          row.collection_date instanceof Date
            ? row.collection_date.toISOString().split("T")[0]
            : row.collection_date,
        lab_name: row.lab_name,
        observationsCount: parseInt(row.observations_count, 10),
      })),
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  }
}
