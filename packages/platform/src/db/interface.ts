import type { PoolClient, QueryResultRow } from "pg";

/**
 * Database configuration interface
 */
export interface DbConfig {
  connectionString: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

/**
 * Database pool interface for dependency injection
 */
export interface Database {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
  connect(): Promise<PoolClient>;
  end(): Promise<void>;
  on(event: "error", listener: (err: Error) => void): void;
}

export type { PoolClient, QueryResultRow };
