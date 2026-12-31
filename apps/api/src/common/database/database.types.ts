import type { QueryResult, QueryResultRow } from 'pg';

export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface ReleasableClient extends Queryable {
  release(err?: Error | boolean): void;
}

export interface PoolLike extends Queryable {
  connect(): Promise<ReleasableClient>;
  end(): Promise<void>;
}

export interface MigrationFile {
  filename: string;
  filepath: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  filename: string;
  checksum: string;
  appliedAt: string;
}

export interface MigrationRunResult {
  table: string;
  directory: string;
  applied: string[];
  skipped: string[];
  totalApplied: number;
}

export interface MigrationStatus {
  table: string;
  tableExists: boolean;
  directory: string;
  appliedCount: number;
  pendingCount: number;
  applied: string[];
  pending: string[];
  latest: string | null;
}

export interface DatabaseHealthStatus {
  status: 'ok' | 'error';
  latencyMs: number;
  database?: string;
  serverVersion?: string;
  migrations?: MigrationStatus;
  error?: string;
}
