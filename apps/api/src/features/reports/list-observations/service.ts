import {
  DEFAULT_PAGE_LIMIT,
  decodeCursor,
  ErrorCode,
  encodeCursor,
  type ListObservationsQuery,
  type ListObservationsResponse,
} from "@health-vitals/contracts";
import type { Database } from "@health-vitals/platform";
import { AppError } from "@health-vitals/platform";
import { z } from "zod";

const ObservationCursorSchema = z.object({
  category: z.string(),
  canonical_name: z.string().min(1),
  id: z.string().uuid(),
});

interface ObservationRow {
  id: string;
  category: string | null;
  cursor_category?: string;
  canonical_name: string;
  raw_name: string | null;
  raw_value: string;
  raw_unit: string | null;
  normalized_value: string | null;
  base_unit: string | null;
  reference_low: string | null;
  reference_high: string | null;
}

export class ListReportObservationsService {
  constructor(private db: Database) {}

  async execute(
    userId: string,
    reportId: string,
    query: ListObservationsQuery = {},
  ): Promise<ListObservationsResponse> {
    const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
    const cursorPayload = query.cursor ? decodeCursor(query.cursor, ObservationCursorSchema) : null;
    if (query.cursor && !cursorPayload) {
      throw new AppError("Invalid pagination cursor", 400, ErrorCode.VALIDATION_ERROR);
    }

    // 1. Verify report ownership via file relationship
    const reportRes = await this.db.query(
      `SELECT r.id FROM reports r
       JOIN files f ON r.file_id = f.id
       WHERE r.id = $1 AND f.user_id = $2`,
      [reportId, userId],
    );

    if (reportRes.rowCount === 0) {
      throw new AppError("Report not found or access denied.", 404, ErrorCode.REPORT_NOT_FOUND);
    }

    const params: (string | number)[] = [reportId];
    let cursorClause = "";
    if (cursorPayload) {
      params.push(cursorPayload.category, cursorPayload.canonical_name, cursorPayload.id);
      const catParam = params.length - 2;
      const nameParam = params.length - 1;
      const idParam = params.length;
      cursorClause = `AND (COALESCE(oc.code, ''), od.canonical_name, o.id) > ($${catParam}, $${nameParam}, $${idParam}::uuid)`;
    }

    params.push(limit + 1);
    const limitParam = params.length;

    // 2. Fetch observations with NULL-safe keyset ordering tie-broken by o.id
    const obsRes = await this.db.query<ObservationRow>(
      `SELECT 
        o.id,
        oc.code as category,
        COALESCE(oc.code, '') as cursor_category,
        od.canonical_name,
        o.raw_name,
        o.raw_value,
        o.raw_unit,
        o.normalized_value,
        od.base_unit,
        o.reference_low,
        o.reference_high
       FROM observations o
       JOIN observation_definitions od ON o.observation_id = od.id
       LEFT JOIN observation_categories oc ON od.category_id = oc.id
       WHERE o.report_id = $1
         ${cursorClause}
       ORDER BY COALESCE(oc.code, '') ASC, od.canonical_name ASC, o.id ASC
       LIMIT $${limitParam}`,
      params,
    );

    const hasMore = obsRes.rows.length > limit;
    const pageRows = hasMore ? obsRes.rows.slice(0, limit) : obsRes.rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow
        ? encodeCursor({
            category: lastRow.cursor_category ?? lastRow.category ?? "",
            canonical_name: lastRow.canonical_name,
            id: lastRow.id,
          })
        : null;

    return {
      observations: pageRows.map((row) => {
        let interpretation = "Normal";
        const val = row.normalized_value ? parseFloat(row.normalized_value) : null;
        const low = row.reference_low ? parseFloat(row.reference_low) : null;
        const high = row.reference_high ? parseFloat(row.reference_high) : null;

        if (val !== null && low !== null && val < low) {
          interpretation = "Low";
        }
        if (val !== null && high !== null && val > high) {
          interpretation = "High";
        }

        return {
          id: row.id,
          name: row.raw_name || row.canonical_name,
          value: row.raw_value,
          unit: row.raw_unit || row.base_unit || null,
          category: row.category || "other",
          interpretation,
          reference_low: low,
          reference_high: high,
        };
      }),
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  }
}
