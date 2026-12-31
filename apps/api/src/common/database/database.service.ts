import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import { EnvConfig } from '../config';
import { PG_POOL } from './database.constants';
import type {
  DatabaseHealthStatus,
  MigrationRunResult,
  MigrationStatus,
  PoolLike,
  ReleasableClient,
} from './database.types';
import { MigrationRunner } from './migration-runner';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: PoolLike,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly migrationRunner: MigrationRunner,
  ) {}

  async onModuleInit(): Promise<void> {
    const shouldRun = this.config.get('DATABASE_RUN_MIGRATIONS', { infer: true });
    if (!shouldRun) {
      this.logger.log('Automatic database migrations disabled (DATABASE_RUN_MIGRATIONS=false)');
      return;
    }

    const result = await this.migrationRunner.runPending();
    this.logger.log(
      `Database migrations ready (${result.applied.length} applied, ${result.skipped.length} skipped, table=${result.table})`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, values);
  }

  async withClient<T>(fn: (client: ReleasableClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  async withTransaction<T>(fn: (client: ReleasableClient) => Promise<T>): Promise<T> {
    return this.withClient(async (client) => {
      await client.query('BEGIN');
      try {
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    });
  }

  runMigrations(): Promise<MigrationRunResult> {
    return this.migrationRunner.runPending();
  }

  getMigrationStatus(): Promise<MigrationStatus> {
    return this.migrationRunner.getStatus();
  }

  async checkHealth(): Promise<DatabaseHealthStatus> {
    const startedAt = Date.now();
    try {
      const info = await this.pool.query<{
        database: string;
        server_version: string;
      }>("SELECT current_database() AS database, current_setting('server_version') AS server_version");
      const migrations = await this.migrationRunner.getStatus();
      const row = info.rows[0];

      return {
        status: 'ok',
        latencyMs: Date.now() - startedAt,
        database: row?.database,
        serverVersion: row?.server_version,
        migrations,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Database health check failed: ${message}`);
      return {
        status: 'error',
        latencyMs: Date.now() - startedAt,
        error: message,
      };
    }
  }
}
