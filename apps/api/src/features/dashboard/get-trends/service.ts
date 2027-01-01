import type {
  DashboardCategory,
  DashboardResponse,
  TrendPoint,
  TrendSeries,
} from "@health-vitals/contracts";
import { type Database, normalizeBiomarker } from "@health-vitals/platform";

interface RawTrendRow {
  canonical_name: string;
  raw_name: string;
  unit: string | null;
  category_code?: string | null;
  report_id?: string | null;
  lab_name?: string | null;
  file_name?: string | null;
  collection_date: Date | string;
  normalized_value: string;
  reference_low: string | null;
  reference_high: string | null;
}

function toTrendPoint(row: RawTrendRow): TrendPoint {
  const dateStr =
    row.collection_date instanceof Date
      ? row.collection_date.toISOString().split("T")[0]
      : String(row.collection_date);

  const point: TrendPoint = {
    date: dateStr,
    value: Number.parseFloat(row.normalized_value),
    reference_low: row.reference_low !== null ? Number.parseFloat(row.reference_low) : null,
    reference_high: row.reference_high !== null ? Number.parseFloat(row.reference_high) : null,
  };

  if (row.report_id) {
    point.report_id = row.report_id;
  }
  if (row.lab_name !== undefined) {
    point.lab_name = row.lab_name;
  }
  if (row.file_name) {
    point.file_name = row.file_name;
  }

  return point;
}

function applySeriesMetadata(
  series: TrendSeries,
  meta: { unit: string | null; category?: string; loincCode?: string; rawName: string },
): void {
  if (!series.unit && meta.unit) {
    series.unit = meta.unit;
  }
  if (!series.category && meta.category) {
    series.category = meta.category;
  }
  if (!series.loinc_code && meta.loincCode) {
    series.loinc_code = meta.loincCode;
  }
  if (!series.raw_name && meta.rawName) {
    series.raw_name = meta.rawName;
  }
}

function upsertSeriesRow(seriesMap: Map<string, TrendSeries>, row: RawTrendRow): void {
  const normalized = normalizeBiomarker({
    canonicalName: row.canonical_name,
    rawName: row.raw_name,
    rawUnit: row.unit,
  });
  const key = normalized.canonicalName;
  const resolvedCategory = row.category_code || normalized.category;

  let series = seriesMap.get(key);
  if (!series) {
    series = {
      canonical_name: key,
      unit: "",
      points: [],
    };
    seriesMap.set(key, series);
  }

  applySeriesMetadata(series, {
    unit: row.unit,
    category: resolvedCategory,
    loincCode: normalized.loincCode,
    rawName: row.raw_name,
  });

  const point = toTrendPoint(row);
  const existingIdx = series.points.findIndex((p) => p.date === point.date);
  if (existingIdx >= 0) {
    series.points[existingIdx] = point;
  } else {
    series.points.push(point);
  }
}

export class GetTrendsService {
  constructor(private db: Database) {}

  async execute(userId: string, category: DashboardCategory): Promise<DashboardResponse> {
    const isAllCategories = category === "all";
    const categoryJoin = isAllCategories
      ? "LEFT JOIN observation_categories oc ON od.category_id = oc.id"
      : "JOIN observation_categories oc ON od.category_id = oc.id";
    const categoryFilter = isAllCategories ? "" : "AND oc.code = $2";
    const params = isAllCategories ? [userId] : [userId, category];

    const query = `
      SELECT 
        od.canonical_name,
        o.raw_name,
        COALESCE(NULLIF(o.raw_unit, ''), od.base_unit) as unit,
        oc.code as category_code,
        r.id as report_id,
        r.collection_date,
        r.lab_name,
        f.original_filename as file_name,
        o.normalized_value,
        o.reference_low,
        o.reference_high
      FROM observations o
      JOIN observation_definitions od ON o.observation_id = od.id
      ${categoryJoin}
      JOIN reports r ON o.report_id = r.id
      JOIN files f ON r.file_id = f.id
      WHERE f.user_id = $1 
        ${categoryFilter}
        AND o.normalized_value IS NOT NULL
      ORDER BY r.collection_date ASC
    `;

    const result = await this.db.query<RawTrendRow>(query, params);
    const seriesMap = new Map<string, TrendSeries>();

    for (const row of result.rows) {
      upsertSeriesRow(seriesMap, row);
    }

    for (const series of seriesMap.values()) {
      series.points.sort((a, b) => a.date.localeCompare(b.date));
    }

    return {
      category,
      series: Array.from(seriesMap.values()),
    };
  }
}
