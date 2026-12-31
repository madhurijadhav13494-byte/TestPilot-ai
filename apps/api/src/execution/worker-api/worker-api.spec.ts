import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type ExecutionContext,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../../common/config';
import type { DatabaseService } from '../../common/database';
import { OrganizationsService } from '../../organizations';
import { ExecutionArtifactsService } from '../artifacts';
import { InternalWorkerAuthGuard } from './worker-api.guard';
import { WorkerApiService } from './worker-api.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const EXEC_A = '77777777-7777-4777-8777-000000000001';
const JOB_A = '88888888-8888-4888-8888-000000000001';
const MISSING_EXEC = '77777777-7777-4777-8777-000000000999';
const WORKER_TOKEN = 'test-internal-worker-secret-token-1234';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function makeHttpContext(headers: Record<string, string>): ExecutionContext {
  const lowered = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        header: (name: string) => lowered[name.toLowerCase()],
      }),
    }),
  } as unknown as ExecutionContext;
}

function createFakeWorkerApiDb() {
  let artSeq = 0;
  let histSeq = 0;
  const executions: Array<Record<string, unknown>> = [
    {
      id: EXEC_A,
      organization_id: ORG_A,
      repository_id: REPO_A,
      analysis_id: null,
      generation_id: null,
      worker_job_id: JOB_A,
      worker_id: null,
      triggered_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      branch: 'main',
      commit_sha: 'abc1234',
      language: 'typescript',
      framework: 'vitest',
      environment: 'node-22',
      dockerfile_path: 'workers/environments/node/Dockerfile',
      status: 'running',
      test_targets: ['src/app.spec.ts'],
      command: ['npm', 'test'],
      resource_limits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
      network_policy: 'none',
      timeout_ms: 300000,
      exit_code: null,
      summary: { total: 1, passed: 0, failed: 0, skipped: 0, durationMs: 0, coveragePercent: null },
      test_results: [],
      logs: ['Execution started'],
      stack_traces: [],
      error: null,
      started_at: new Date('2026-12-31T10:00:00.000Z'),
      finished_at: null,
      created_at: new Date('2026-12-31T09:59:55.000Z'),
      updated_at: new Date('2026-12-31T10:00:00.000Z'),
    },
  ];
  const workerJobs = [{ id: JOB_A, status: 'running', worker_id: null, result: null, error: null }];
  const artifacts: Array<Record<string, unknown>> = [];
  const history: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('SELECT * FROM test_executions WHERE id = $1')) {
      const found = executions.find((e) => e.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('UPDATE test_executions')) {
      const found = executions.find((e) => e.id === values[0]);
      if (found) {
        found.status = values[1];
        found.worker_id = values[2] ?? found.worker_id;
        found.exit_code = values[3] ?? found.exit_code;
        found.summary = JSON.parse(String(values[4]));
        found.test_results = JSON.parse(String(values[5]));
        found.logs = JSON.parse(String(values[6]));
        found.stack_traces = JSON.parse(String(values[7]));
        found.error = values[8];
        found.started_at = values[9];
        found.finished_at = values[10];
        found.updated_at = new Date();
      }
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('UPDATE worker_jobs')) {
      const job = workerJobs.find((j) => j.id === values[0]);
      if (job) {
        job.status = String(values[1]);
        job.worker_id = (values[2] as string | null) ?? job.worker_id;
        job.result = JSON.parse(String(values[3]));
        job.error = (values[4] as string | null) ?? null;
      }
      return makeResult([]);
    }
    if (sql.startsWith('INSERT INTO execution_artifacts')) {
      const row = {
        id: `99999999-9999-4999-8999-${String(++artSeq).padStart(12, '0')}`,
        execution_id: values[0],
        organization_id: values[1],
        repository_id: values[2],
        name: values[3],
        artifact_type: values[4],
        mime_type: values[5],
        size_bytes: values[6],
        storage_key: values[7],
        content_text: values[8],
        metadata: JSON.parse(String(values[9])),
        created_at: new Date(),
      };
      artifacts.push(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO execution_history')) {
      const row = {
        id: `88888888-8888-4888-8888-${String(++histSeq).padStart(12, '0')}`,
        execution_id: values[0],
        organization_id: values[1],
        repository_id: values[2],
        event_type: values[3],
        status: values[4],
        actor_type: values[5],
        actor_id: values[6],
        message: values[7],
        payload: JSON.parse(String(values[8])),
        created_at: new Date(),
      };
      history.push(row);
      return makeResult([row] as unknown as T[]);
    }
    throw new Error(`Unhandled SQL in worker-api.spec: ${sql}`);
  };

  return { db: { query } as unknown as DatabaseService, executions, workerJobs, artifacts, history };
}

describe('Internal worker results API (T061)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'teatpilot-worker-api-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('fails closed when INTERNAL_WORKER_TOKEN is unset and validates token via header or Bearer', () => {
    const unsetGuard = new InternalWorkerAuthGuard({
      get: () => undefined,
    } as unknown as ConfigService<EnvConfig, true>);
    expect(() => unsetGuard.canActivate(makeHttpContext({}))).toThrow(ServiceUnavailableException);

    const guard = new InternalWorkerAuthGuard({
      get: (key: string) => (key === 'INTERNAL_WORKER_TOKEN' ? WORKER_TOKEN : undefined),
    } as unknown as ConfigService<EnvConfig, true>);

    expect(() => guard.canActivate(makeHttpContext({}))).toThrow(UnauthorizedException);
    expect(() =>
      guard.canActivate(makeHttpContext({ 'x-internal-worker-token': 'wrong-token' })),
    ).toThrow(UnauthorizedException);
    expect(
      guard.canActivate(makeHttpContext({ 'x-internal-worker-token': WORKER_TOKEN })),
    ).toBe(true);
    expect(
      guard.canActivate(makeHttpContext({ authorization: `Bearer ${WORKER_TOKEN}` })),
    ).toBe(true);
  });

  it('persists results, logs, extracted stack traces, artifacts, worker job status, and history', async () => {
    const fake = createFakeWorkerApiDb();
    const orgs = new OrganizationsService(fake.db);
    const config = {
      get: (key: string) => (key === 'ARTIFACTS_DIR' ? tempDir : undefined),
    } as unknown as ConfigService<EnvConfig, true>;
    const artifactsService = new ExecutionArtifactsService(fake.db, config, orgs);
    const service = new WorkerApiService(fake.db, artifactsService);

    const result = await service.submitExecutionResults(EXEC_A, {
      workerId: 'worker-node-1',
      status: 'failed',
      exitCode: 1,
      logs: ['Running vitest...', 'FAIL src/app.spec.ts > rejects invalid payload'],
      testResults: [
        {
          name: 'accepts valid payload',
          file: 'src/app.spec.ts',
          status: 'passed',
          durationMs: 120,
        },
        {
          name: 'rejects invalid payload',
          file: 'src/app.spec.ts',
          status: 'failed',
          durationMs: 45,
          errorMessage: 'Expected 400 but got 500',
          stackTrace: 'AssertionError: Expected 400\n    at src/app.spec.ts:42:10',
        },
      ],
      artifacts: [
        {
          name: 'coverage.json',
          artifactType: 'coverage',
          content: '{"total":84.2}',
        },
      ],
    });

    expect(result.execution.status).toBe('failed');
    expect(result.execution.exitCode).toBe(1);
    expect(result.execution.workerId).toBe('worker-node-1');
    expect(result.execution.summary).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
      durationMs: 165,
    });
    expect(result.execution.logs).toContain('Execution started');
    expect(result.execution.logs).toContain('Running vitest...');
    expect(result.execution.stackTraces).toHaveLength(1);
    expect(result.execution.stackTraces[0].testName).toBe('rejects invalid payload');

    // Stored explicit coverage artifact + auto-generated stack-traces.log + execution.log
    expect(result.artifacts.map((a) => a.artifactType).sort()).toEqual([
      'coverage',
      'log',
      'stack_trace',
    ]);
    expect(fake.workerJobs[0].status).toBe('failed');
    expect(result.historyEvent.eventType).toBe('failed');
    expect(result.historyEvent.actorId).toBe('worker-node-1');

    // Unknown execution returns 404
    await expect(
      service.submitExecutionResults(MISSING_EXEC, { status: 'completed' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
