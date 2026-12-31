import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import { EnvConfig } from '../config';
import { DatabaseService } from './database.service';
import type { MigrationStatus, PoolLike, ReleasableClient } from './database.types';
import { MigrationRunner } from './migration-runner';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[] = []): QueryResult<T> {
  return {
    rows,
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    fields: [],
  };
}

describe('DatabaseService', () => {
  const sampleStatus: MigrationStatus = {
    table: 'schema_migrations',
    tableExists: true,
    directory: '/app/db/migrations',
    appliedCount: 2,
    pendingCount: 0,
    applied: ['0001_users.sql', '0002_orgs.sql'],
    pending: [],
    latest: '0002_orgs.sql',
  };

  function createDeps(overrides?: {
    runMigrations?: boolean;
    queryImpl?: PoolLike['query'];
    clientQueryImpl?: ReleasableClient['query'];
  }) {
    const end = vi.fn(async () => undefined);
    const release = vi.fn();
    const clientQuery = vi.fn(overrides?.clientQueryImpl ?? (async () => makeResult([])));
    const poolQuery = vi.fn(
      overrides?.queryImpl ??
        (async () =>
          makeResult([
            {
              database: 'teatpilot',
              server_version: '16.6',
            },
          ])),
    );

    const pool: PoolLike = {
      query: poolQuery as unknown as PoolLike['query'],
      connect: async () => ({
        query: clientQuery as unknown as ReleasableClient['query'],
        release,
      }),
      end,
    };

    const config = new ConfigService<EnvConfig, true>({
      DATABASE_RUN_MIGRATIONS: overrides?.runMigrations ?? true,
    } as EnvConfig);

    const runner = {
      runPending: vi.fn(async () => ({
        table: 'schema_migrations',
        directory: '/app/db/migrations',
        applied: ['0002_orgs.sql'],
        skipped: ['0001_users.sql'],
        totalApplied: 2,
      })),
      getStatus: vi.fn(async () => sampleStatus),
    } as unknown as MigrationRunner;

    const service = new DatabaseService(pool, config, runner);
    return { service, poolQuery, clientQuery, release, end, runner };
  }

  it('runs pending migrations on module init when enabled', async () => {
    const { service, runner } = createDeps({ runMigrations: true });
    await service.onModuleInit();
    expect(runner.runPending).toHaveBeenCalledTimes(1);
  });

  it('skips migrations on module init when disabled', async () => {
    const { service, runner } = createDeps({ runMigrations: false });
    await service.onModuleInit();
    expect(runner.runPending).not.toHaveBeenCalled();
  });

  it('closes pool on module destroy', async () => {
    const { service, end } = createDeps();
    await service.onModuleDestroy();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('commits transactions on success and rolls back on error', async () => {
    const ok = createDeps();
    const value = await ok.service.withTransaction(async (client) => {
      await client.query('INSERT INTO users (id) VALUES ($1)', ['u1']);
      return 'done';
    });
    expect(value).toBe('done');
    expect(ok.clientQuery.mock.calls.map((c) => c[0])).toEqual([
      'BEGIN',
      'INSERT INTO users (id) VALUES ($1)',
      'COMMIT',
    ]);
    expect(ok.release).toHaveBeenCalledTimes(1);

    const fail = createDeps({
      clientQueryImpl: async (sql: string) => {
        if (sql.includes('INSERT')) {
          throw new Error('duplicate key');
        }
        return makeResult([]);
      },
    });
    await expect(
      fail.service.withTransaction(async (client) => {
        await client.query('INSERT INTO users (id) VALUES ($1)', ['u1']);
      }),
    ).rejects.toThrow('duplicate key');
    expect(fail.clientQuery.mock.calls.map((c) => c[0])).toEqual([
      'BEGIN',
      'INSERT INTO users (id) VALUES ($1)',
      'ROLLBACK',
    ]);
    expect(fail.release).toHaveBeenCalledTimes(1);
  });

  it('returns healthy status with database metadata and migration status', async () => {
    const { service } = createDeps();
    const health = await service.checkHealth();

    expect(health.status).toBe('ok');
    expect(health.database).toBe('teatpilot');
    expect(health.serverVersion).toBe('16.6');
    expect(typeof health.latencyMs).toBe('number');
    expect(health.migrations).toEqual(sampleStatus);
  });

  it('returns error status when database query fails', async () => {
    const { service } = createDeps({
      queryImpl: async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
      },
    });

    const health = await service.checkHealth();
    expect(health.status).toBe('error');
    expect(health.error).toContain('ECONNREFUSED');
    expect(typeof health.latencyMs).toBe('number');
  });
});
