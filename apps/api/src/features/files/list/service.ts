import {
  DEFAULT_PAGE_LIMIT,
  decodeCursor,
  ErrorCode,
  encodeCursor,
  type ListFilesQuery,
  type ListFilesResponse,
} from "@health-vitals/contracts";
import { AppError, type Database, type Logger } from "@health-vitals/platform";
import { z } from "zod";

const FileCursorSchema = z.object({
  created_at: z
    .string()
    .min(1)
    .refine((value) => Number.isFinite(Date.parse(value)), { message: "Invalid timestamp" }),
  id: z.string().uuid(),
});

interface FileListRow {
  id: string;
  original_filename: string;
  status: ListFilesResponse["files"][number]["status"];
  created_at: Date;
  cursor_created_at?: string;
  processed_at: Date | null;
}

export class ListFilesService {
  constructor(
    private db: Database,
    private logger: Logger,
  ) {}

  async execute(userId: string, query: ListFilesQuery = {}): Promise<ListFilesResponse> {
    this.logger.debug(`Listing files for user ${userId}`, { query });

    const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
    const cursorPayload = query.cursor ? decodeCursor(query.cursor, FileCursorSchema) : null;
    if (query.cursor && !cursorPayload) {
      throw new AppError("Invalid pagination cursor", 400, ErrorCode.VALIDATION_ERROR);
    }

    let sql = `
      SELECT
        id,
        original_filename,
        status,
        created_at,
        to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
        processed_at
      FROM files
      WHERE user_id = $1
    `;
    const params: (string | number)[] = [userId];

    if (query.status) {
      params.push(query.status);
      sql += ` AND status = $${params.length}`;
    }

    if (cursorPayload) {
      params.push(cursorPayload.created_at, cursorPayload.id);
      const tsParam = params.length - 1;
      const idParam = params.length;
      sql += ` AND (created_at, id) < ($${tsParam}::timestamptz, $${idParam}::uuid)`;
    }

    params.push(limit + 1);
    sql += ` ORDER BY created_at DESC, id DESC LIMIT $${params.length}`;

    const result = await this.db.query<FileListRow>(sql, params);
    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow
        ? encodeCursor({
            created_at: lastRow.cursor_created_at ?? lastRow.created_at.toISOString(),
            id: lastRow.id,
          })
        : null;

    return {
      files: pageRows.map((row) => ({
        id: row.id,
        filename: row.original_filename,
        status: row.status,
        created_at: row.created_at.toISOString(),
        processed_at: row.processed_at?.toISOString() ?? null,
      })),
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  }
}
