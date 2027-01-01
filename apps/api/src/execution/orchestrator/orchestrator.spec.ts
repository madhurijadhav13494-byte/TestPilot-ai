import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../../common/config';
import type { DatabaseService, ReleasableClient } from '../../common/database';
import type { OrganizationsService } from '../../organizations';
import { WorkerOrchestratorService } from './orchestrator.service';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

describe('WorkerOrchestratorService (T056)', () => {
  it('claims, completes, and aggregates worker queue stats', async () => {
    const jobs: Array<Record<string, unknown>> = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        organization_id: ORG_ID,
        created_by: USER_ID,
        kind: 'playwright',
        status: 'queued',
        payload: {},
        result: null,
        error: null,
        resource_limits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
        network_policy: 'none',
        timeout_ms: 60000,
        worker_id: null,
        attempts: 0,
        max_attempts: 3,
        started_at: null,
        finished_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ];

    const query = async <T extends QueryResultRow = QueryResultRow>(
      text: string,
      values: unknown[] = [],
    ): Promise<QueryResult<T>> => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (sql.startsWith("UPDATE worker_jobs SET status = 'running'")) {
        const queued = jobs.find((j) => j.status === 'queued');
        if (!queued) return makeResult([]);
        queued.status = 'running';
        queued.worker_id = values[0];
        queued.attempts = Number(queued.attempts) + 1;
        return makeResult([queued] as unknown as T[]);
      }
      if (sql.startsWith('UPDATE worker_jobs SET status = $3')) {
        const job = jobs.find((j) => j.id === values[0] && j.worker_id === values[1] && j.status === 'running');
        if (!job) return makeResult([]);
        job.status = values[2];
        job.result = values[3] ? JSON.parse(String(values[3])) : null;
        job.error = values[4];
        return makeResult([job] as unknown as T[]);
      }
      if (sql.startsWith('SELECT status, COUNT(*)::int AS count FROM worker_jobs')) {
        const counts = new Map<string, number>();
        for (const j of jobs) {
          const s = String(j.status);
          counts.set(s, (counts.get(s) ?? 0) + 1);
        }
        return makeResult(
          Array.from(counts.entries()).map(([status, count]) => ({ status, count })) as unknown as T[],
        );
      }
      throw new Error(`Unhandled SQL: ${sql}`);
    };

    const client: ReleasableClient = { query, release: () => undefined };
    const db = {
      query,
      withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
    } as unknown as DatabaseService;
    const config = new ConfigService<EnvConfig, true>({
      WORKER_MEMORY_MB: 512,
      WORKER_TIMEOUT_MS: 300000,
    } as EnvConfig);
    const orgs = {
      requireMembershipOrNotFound: vi.fn(async () => ({ organizationId: ORG_ID, role: 'developer' })),
    } as unknown as OrganizationsService;

    const service = new WorkerOrchestratorService(db, config, orgs);

    const claimed = await service.claimNextJob('worker-1');
    expect(claimed?.status).toBe('running');
    expect(claimed?.workerId).toBe('worker-1');
    expect(claimed?.attempts).toBe(1);

    await expect(
      service.completeJob(claimed!.jobId, 'wrong-worker', { status: 'completed' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const completed = await service.completeJob(claimed!.jobId, 'worker-1', {
      status: 'completed',
      result: { passed: 12 },
    });
    expect(completed.status).toBe('completed');
    expect(completed.result).toEqual({ passed: 12 });

    const stats = await service.getQueueStats();
    expect(stats.completed).toBe(1);
    expect(stats.queued).toBe(0);
  });

  it('scales horizontally across 50 concurrent workers without double-claiming jobs (NFR-008)', async () => {
    const jobs: Array<Record<string, unknown>> = Array.from({ length: 50 }, (_, idx) => ({
      id: `33333333-3333-4333-8333-${String(idx + 1).padStart(12, '0')}`,
      organization_id: ORG_ID,
      created_by: USER_ID,
      kind: 'test-execution',
      status: 'queued',
      payload: { shard: idx },
      result: null,
      error: null,
      resource_limits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
      network_policy: 'none',
      timeout_ms: 60000,
      worker_id: null,
      attempts: 0,
      max_attempts: 3,
      started_at: null,
      finished_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    }));

    const query = async <T extends QueryResultRow = QueryResultRow>(
      text: string,
      values: unknown[] = [],
    ): Promise<QueryResult<T>> => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (sql.includes('FOR UPDATE SKIP LOCKED')) {
        const queued = jobs.find((j) => j.status === 'queued');
        if (!queued) return makeResult([]);
        queued.status = 'running';
        queued.worker_id = values[0];
        queued.attempts = Number(queued.attempts) + 1;
        return makeResult([queued] as unknown as T[]);
      }
      if (sql.startsWith('SELECT status, COUNT(*)::int AS count FROM worker_jobs')) {
        const running = jobs.filter((j) => j.status === 'running').length;
        const queued = jobs.filter((j) => j.status === 'queued').length;
        return makeResult([
          { status: 'running', count: running },
          { status: 'queued', count: queued },
        ] as unknown as T[]);
      }
      throw new Error(`Unhandled SQL: ${sql}`);
    };

    const client: ReleasableClient = { query, release: () => undefined };
    const db = {
      query,
      withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
    } as unknown as DatabaseService;
    const config = new ConfigService<EnvConfig, true>({
      WORKER_MEMORY_MB: 512,
      WORKER_TIMEOUT_MS: 300000,
    } as EnvConfig);
    const orgs = {
      requireMembershipOrNotFound: vi.fn(async () => ({ organizationId: ORG_ID, role: 'developer' })),
    } as unknown as OrganizationsService;

    const service = new WorkerOrchestratorService(db, config, orgs);
    const claimed = await Promise.all(
      Array.from({ length: 50 }, (_, idx) => service.claimNextJob(`worker-${idx + 1}`)),
    );

    const nonNull = claimed.filter((job): job is NonNullable<typeof job> => job !== null);
    expect(nonNull).toHaveLength(50);
    expect(new Set(nonNull.map((job) => job.jobId)).size).toBe(50);
    expect(new Set(nonNull.map((job) => job.workerId)).size).toBe(50);

    const stats = await service.getQueueStats();
    expect(stats.running).toBe(50);
    expect(stats.queued).toBe(0);
  });
});
