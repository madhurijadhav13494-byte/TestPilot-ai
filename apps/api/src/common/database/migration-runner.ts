import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../config';
import { DEFAULT_MIGRATIONS_TABLE, MIGRATION_LOCK_KEY, PG_POOL } from './database.constants';
import type {
  AppliedMigration,
  MigrationFile,
  MigrationRunResult,
  MigrationStatus,
  PoolLike,
  Queryable,
} from './database.types';

const SAFE_TABLE_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const UNDEFINED_TABLE_CODE = '42P01';

export interface MigrationRunnerOptions {
  migrationsDir?: string;
  tableName?: string;
}

function assertSafeTableName(tableName: string): string {
  if (!SAFE_TABLE_NAME.test(tableName)) {
    throw new Error(`Invalid migrations table name: "${tableName}"`);
  }
  return tableName;
}

function isUndefinedTableError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === UNDEFINED_TABLE_CODE
  );
}

export function resolveMigrationsDir(explicitDir?: string): string {
  if (explicitDir && explicitDir.trim().length > 0) {
    return resolve(explicitDir.trim());
  }

  const candidates = [
    resolve(process.cwd(), 'db', 'migrations'),
    resolve(process.cwd(), '..', '..', 'db', 'migrations'),
    resolve(__dirname, '..', '..', '..', '..', '..', 'db', 'migrations'),
    resolve(__dirname, '..', '..', '..', '..', 'db', 'migrations'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

export function computeChecksum(sql: string): string {
  return createHash('sha256').update(sql, 'utf8').digest('hex');
}

export function loadMigrationFiles(migrationsDir: string): MigrationFile[] {
  if (!existsSync(migrationsDir)) {
    throw new Error(`Migrations directory does not exist: ${migrationsDir}`);
  }

  const entries = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return entries.map((filename) => {
    const filepath = join(migrationsDir, filename);
    const sql = readFileSync(filepath, 'utf8');
    return {
      filename,
      filepath,
      sql,
      checksum: computeChecksum(sql),
    };
  });
}

@Injectable()
export class MigrationRunner {
  private readonly logger = new Logger(MigrationRunner.name);
  private readonly migrationsDir: string;
  private readonly tableName: string;

  constructor(
    @Inject(PG_POOL) private readonly pool: PoolLike,
    @Optional() private readonly config?: ConfigService<EnvConfig, true>,
    @Optional() options?: MigrationRunnerOptions,
  ) {
    const configuredDir =
      options?.migrationsDir ?? this.config?.get('DATABASE_MIGRATIONS_DIR', { infer: true });
    this.migrationsDir = resolveMigrationsDir(configuredDir);
    this.tableName = assertSafeTableName(options?.tableName ?? DEFAULT_MIGRATIONS_TABLE);
  }

  getMigrationsDir(): string {
    return this.migrationsDir;
  }

  getTableName(): string {
    return this.tableName;
  }

  async ensureMigrationsTable(client: Queryable): Promise<void> {
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${this.tableName} (
        filename TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  async runPending(): Promise<MigrationRunResult> {
    const files = loadMigrationFiles(this.migrationsDir);
    const client = await this.pool.connect();
    let lockAcquired = false;

    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
      lockAcquired = true;

      await this.ensureMigrationsTable(client);
      const appliedRows = await this.fetchAppliedMigrations(client);
      const appliedByName = new Map(appliedRows.map((row) => [row.filename, row]));

      const applied: string[] = [];
      const skipped: string[] = [];

      for (const file of files) {
        const existing = appliedByName.get(file.filename);
        if (existing) {
          if (existing.checksum !== file.checksum) {
            throw new Error(
              `Migration checksum mismatch for "${file.filename}": expected ${existing.checksum}, got ${file.checksum}`,
            );
          }
          skipped.push(file.filename);
          continue;
        }

        this.logger.log(`Applying migration ${file.filename}`);
        await client.query('BEGIN');
        try {
          await client.query(file.sql);
          await client.query(`INSERT INTO ${this.tableName} (filename, checksum) VALUES ($1, $2)`, [
            file.filename,
            file.checksum,
          ]);
          await client.query('COMMIT');
          applied.push(file.filename);
        } catch (err) {
          await client.query('ROLLBACK');
          const message = err instanceof Error ? err.message : String(err);
          throw new Error(`Failed to apply migration "${file.filename}": ${message}`);
        }
      }

      return {
        table: this.tableName,
        directory: this.migrationsDir,
        applied,
        skipped,
        totalApplied: skipped.length + applied.length,
      };
    } finally {
      if (lockAcquired) {
        try {
          await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(`Failed to release migration advisory lock: ${message}`);
        }
      }
      client.release();
    }
  }

  async getStatus(): Promise<MigrationStatus> {
    const files = loadMigrationFiles(this.migrationsDir);
    let tableExists = true;
    let appliedRows: AppliedMigration[] = [];

    try {
      appliedRows = await this.fetchAppliedMigrations(this.pool);
    } catch (err) {
      if (!isUndefinedTableError(err)) {
        throw err;
      }
      tableExists = false;
    }

    const appliedSet = new Set(appliedRows.map((row) => row.filename));
    const applied = appliedRows.map((row) => row.filename);
    const pending = files.filter((file) => !appliedSet.has(file.filename)).map((f) => f.filename);

    return {
      table: this.tableName,
      tableExists,
      directory: this.migrationsDir,
      appliedCount: applied.length,
      pendingCount: pending.length,
      applied,
      pending,
      latest: applied.length > 0 ? applied[applied.length - 1] : null,
    };
  }

  private async fetchAppliedMigrations(client: Queryable): Promise<AppliedMigration[]> {
    const result = await client.query<{
      filename: string;
      checksum: string;
      applied_at: Date | string;
    }>(`SELECT filename, checksum, applied_at FROM ${this.tableName} ORDER BY filename ASC`);

    return result.rows.map((row) => ({
      filename: row.filename,
      checksum: row.checksum,
      appliedAt:
        row.applied_at instanceof Date ? row.applied_at.toISOString() : String(row.applied_at),
    }));
  }
}
