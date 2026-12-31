import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { QueryResult, QueryResultRow } from 'pg';
import type { PoolLike, ReleasableClient } from './database.types';
import {
  computeChecksum,
  loadMigrationFiles,
  MigrationRunner,
  resolveMigrationsDir,
} from './migration-runner';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[] = []): QueryResult<T> {
  return {
    rows,
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    fields: [],
  };
}

interface FakeClientOptions {
  appliedRows?: Array<{ filename: string; checksum: string; applied_at: Date }>;
  failOnSqlContaining?: string;
  undefinedTable?: boolean;
}

function createFakePool(options: FakeClientOptions = {}) {
  const executedSql: Array<{ text: string; values?: unknown[] }> = [];
  const applied = [...(options.appliedRows ?? [])];
  const released = { count: 0 };

  const runQuery = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<T>> => {
    executedSql.push({ text: text.trim(), values });

    if (options.failOnSqlContaining && text.includes(options.failOnSqlContaining)) {
      throw new Error(`Simulated SQL error on: ${options.failOnSqlContaining}`);
    }

    if (text.includes('SELECT filename, checksum, applied_at FROM')) {
      if (options.undefinedTable) {
        const err = new Error('relation "schema_migrations" does not exist') as Error & {
          code: string;
        };
        err.code = '42P01';
        throw err;
      }
      return makeResult(
        [...applied].sort((a, b) => a.filename.localeCompare(b.filename)) as unknown as T[],
      );
    }

    if (text.includes('INSERT INTO') && values && values.length === 2) {
      applied.push({
        filename: String(values[0]),
        checksum: String(values[1]),
        applied_at: new Date('2026-01-15T10:00:00.000Z'),
      });
      return makeResult([]);
    }

    return makeResult([]);
  };

  const client: ReleasableClient = {
    query: runQuery,
    release: () => {
      released.count += 1;
    },
  };

  const pool: PoolLike = {
    query: runQuery,
    connect: async () => client,
    end: async () => undefined,
  };

  return { pool, executedSql, applied, released };
}

describe('migration-runner', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'teatpilot-migrations-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('resolves explicit migrations directory', () => {
    expect(resolveMigrationsDir(tempDir)).toBe(tempDir);
  });

  it('loads only .sql files in lexicographical order with sha256 checksums', () => {
    writeFileSync(join(tempDir, '.gitkeep'), '');
    writeFileSync(join(tempDir, 'README.md'), 'ignore me');
    writeFileSync(join(tempDir, '0002_orgs.sql'), 'CREATE TABLE orgs (id INT);');
    writeFileSync(join(tempDir, '0001_users.sql'), 'CREATE TABLE users (id INT);');

    const files = loadMigrationFiles(tempDir);
    expect(files.map((f) => f.filename)).toEqual(['0001_users.sql', '0002_orgs.sql']);
    expect(files[0].checksum).toBe(computeChecksum('CREATE TABLE users (id INT);'));
  });

  it('throws when migrations directory does not exist', () => {
    const missing = join(tempDir, 'does-not-exist');
    expect(() => loadMigrationFiles(missing)).toThrow(/does not exist/);
  });

  it('rejects unsafe migration table names', () => {
    const { pool } = createFakePool();
    expect(() => new MigrationRunner(pool, undefined, { tableName: 'bad; DROP TABLE x' })).toThrow(
      /Invalid migrations table name/,
    );
  });

  it('applies pending migrations in order with advisory lock and skips already-applied ones', async () => {
    const sql1 = 'CREATE TABLE users (id UUID PRIMARY KEY);';
    const sql2 = 'CREATE TABLE organizations (id UUID PRIMARY KEY);';
    writeFileSync(join(tempDir, '0001_users.sql'), sql1);
    writeFileSync(join(tempDir, '0002_orgs.sql'), sql2);

    const { pool, executedSql, applied, released } = createFakePool({
      appliedRows: [
        {
          filename: '0001_users.sql',
          checksum: computeChecksum(sql1),
          applied_at: new Date('2026-01-10T00:00:00.000Z'),
        },
      ],
    });

    const runner = new MigrationRunner(pool, undefined, { migrationsDir: tempDir });
    const result = await runner.runPending();

    expect(result).toEqual({
      table: 'schema_migrations',
      directory: tempDir,
      applied: ['0002_orgs.sql'],
      skipped: ['0001_users.sql'],
      totalApplied: 2,
    });
    expect(applied.map((r) => r.filename)).toEqual(['0001_users.sql', '0002_orgs.sql']);
    expect(released.count).toBe(1);

    const sqlTexts = executedSql.map((q) => q.text);
    expect(sqlTexts.some((q) => q.startsWith('SELECT pg_advisory_lock'))).toBe(true);
    expect(sqlTexts.some((q) => q.includes('CREATE TABLE IF NOT EXISTS schema_migrations'))).toBe(
      true,
    );
    expect(sqlTexts).toContain('BEGIN');
    expect(sqlTexts).toContain('COMMIT');
    expect(sqlTexts.some((q) => q.startsWith('SELECT pg_advisory_unlock'))).toBe(true);
  });

  it('throws on checksum mismatch for an already-applied migration and releases lock', async () => {
    writeFileSync(join(tempDir, '0001_users.sql'), 'CREATE TABLE users (id INT, email TEXT);');

    const { pool, executedSql, released } = createFakePool({
      appliedRows: [
        {
          filename: '0001_users.sql',
          checksum: computeChecksum('CREATE TABLE users (id INT);'),
          applied_at: new Date('2026-01-10T00:00:00.000Z'),
        },
      ],
    });

    const runner = new MigrationRunner(pool, undefined, { migrationsDir: tempDir });
    await expect(runner.runPending()).rejects.toThrow(/checksum mismatch/i);
    expect(released.count).toBe(1);
    expect(executedSql.some((q) => q.text.startsWith('SELECT pg_advisory_unlock'))).toBe(true);
  });

  it('rolls back transaction and releases lock when a migration fails', async () => {
    writeFileSync(join(tempDir, '0001_broken.sql'), 'INVALID SQL STATEMENT;');

    const { pool, executedSql, applied, released } = createFakePool({
      failOnSqlContaining: 'INVALID SQL STATEMENT',
    });

    const runner = new MigrationRunner(pool, undefined, { migrationsDir: tempDir });
    await expect(runner.runPending()).rejects.toThrow(/Failed to apply migration "0001_broken.sql"/);
    expect(applied).toHaveLength(0);
    expect(released.count).toBe(1);

    const sqlTexts = executedSql.map((q) => q.text);
    expect(sqlTexts).toContain('BEGIN');
    expect(sqlTexts).toContain('ROLLBACK');
    expect(sqlTexts.some((q) => q.startsWith('SELECT pg_advisory_unlock'))).toBe(true);
  });

  it('reports applied and pending migrations in getStatus()', async () => {
    const sql1 = 'CREATE TABLE users (id INT);';
    const sql2 = 'CREATE TABLE sessions (id INT);';
    writeFileSync(join(tempDir, '0001_users.sql'), sql1);
    writeFileSync(join(tempDir, '0002_sessions.sql'), sql2);

    const { pool } = createFakePool({
      appliedRows: [
        {
          filename: '0001_users.sql',
          checksum: computeChecksum(sql1),
          applied_at: new Date('2026-01-10T00:00:00.000Z'),
        },
      ],
    });

    const runner = new MigrationRunner(pool, undefined, { migrationsDir: tempDir });
    const status = await runner.getStatus();

    expect(status).toEqual({
      table: 'schema_migrations',
      tableExists: true,
      directory: tempDir,
      appliedCount: 1,
      pendingCount: 1,
      applied: ['0001_users.sql'],
      pending: ['0002_sessions.sql'],
      latest: '0001_users.sql',
    });
  });

  it('handles missing schema_migrations table (42P01) in getStatus()', async () => {
    writeFileSync(join(tempDir, '0001_users.sql'), 'CREATE TABLE users (id INT);');

    const { pool } = createFakePool({ undefinedTable: true });
    const runner = new MigrationRunner(pool, undefined, { migrationsDir: tempDir });
    const status = await runner.getStatus();

    expect(status.tableExists).toBe(false);
    expect(status.appliedCount).toBe(0);
    expect(status.pendingCount).toBe(1);
    expect(status.pending).toEqual(['0001_users.sql']);
    expect(status.latest).toBeNull();
  });
});
