import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { ExecutionService, selectExecutionEnvironment } from './execution.service';
import type { WorkerOrchestratorService } from './orchestrator';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const ANALYSIS_A = '66666666-6666-4666-8666-666666666601';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeExecutionDb() {
  let seq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [
    { id: REPO_A, organization_id: ORG_A, full_name: 'org-alpha/py-api', default_branch: 'main' },
  ];
  const analyses = [
    {
      id: ANALYSIS_A,
      organization_id: ORG_A,
      repository_id: REPO_A,
      conventions: {
        primaryLanguage: 'Python',
        primaryTestFramework: 'pytest',
      },
    },
  ];
  const executions: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, full_name, default_branch FROM repositories')) {
      const found = repos.find((r) => r.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, conventions FROM repository_analyses')) {
      const found = analyses.find(
        (a) => a.repository_id === values[0] || (a.id === values[0] && a.repository_id === values[1]),
      );
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO test_executions')) {
      const row = {
        id: `77777777-7777-4777-8777-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        analysis_id: values[2],
        generation_id: values[3],
        worker_job_id: values[4],
        triggered_by: values[5],
        branch: values[6],
        commit_sha: values[7],
        language: values[8],
        framework: values[9],
        environment: values[10],
        dockerfile_path: values[11],
        status: 'queued',
        test_targets: JSON.parse(String(values[12])),
        command: JSON.parse(String(values[13])),
        resource_limits: JSON.parse(String(values[14])),
        network_policy: values[15],
        timeout_ms: values[16],
        summary: JSON.parse(String(values[17])),
        logs: JSON.parse(String(values[18])),
        error: null,
        started_at: null,
        finished_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      executions.unshift(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM test_executions WHERE id = $1')) {
      const found = executions.find((e) => e.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM test_executions WHERE repository_id = $1')) {
      return makeResult(
        executions.filter((e) => e.repository_id === values[0] && e.organization_id === values[1]) as unknown as T[],
      );
    }
    if (sql.startsWith('UPDATE test_executions')) {
      const found = executions.find((e) => e.worker_job_id === values[0]);
      if (found) {
        found.status = values[1];
        found.summary = JSON.parse(String(values[2]));
        found.logs = JSON.parse(String(values[3]));
        found.error = values[4];
        found.finished_at = new Date();
      }
      return makeResult([]);
    }
    if (sql.startsWith('INSERT INTO execution_history')) {
      return makeResult([]);
    }
    throw new Error(`Unhandled SQL in execution.spec: ${sql}`);
  };

  return { service: { query } as unknown as DatabaseService, executions };
}

describe('Execution API & environments (T055, T057)', () => {
  it('maps Python, Node, Java, and Go to dedicated execution environments', () => {
    expect(selectExecutionEnvironment('Python', 'pytest').spec.id).toBe('python-3.12');
    expect(selectExecutionEnvironment('TypeScript', 'vitest').spec.id).toBe('node-22');
    expect(selectExecutionEnvironment('Java', 'junit').spec.id).toBe('java-21');
    expect(selectExecutionEnvironment('Go', 'go-test').spec.id).toBe('go-1.23');
  });

  it('creates and retrieves executions from real analyzed repo data with RBAC and isolation', async () => {
    const db = createFakeExecutionDb();
    const orgs = new OrganizationsService(db.service);
    const orchestrator = {
      enqueueJob: vi.fn().mockResolvedValue({
        jobId: '88888888-8888-4888-8888-888888888801',
        resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
        networkPolicy: 'none',
        timeoutMs: 300000,
      }),
      registerCompletionHook: vi.fn(),
    } as unknown as WorkerOrchestratorService;

    const service = new ExecutionService(db.service, orgs, orchestrator);
    service.onModuleInit();

    // Viewer forbidden
    await expect(
      service.createExecution(USER_VIEWER_A, REPO_A, { branch: 'main' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Auto-selects python-3.12 from seeded repository_analyses row
    const created = await service.createExecution(USER_ADMIN_A, REPO_A, {
      branch: 'main',
      testTargets: ['tests/test_api.py'],
    });
    expect(created.environment).toBe('python-3.12');
    expect(created.framework).toBe('pytest');
    expect(created.dockerfilePath).toBe('workers/environments/python/Dockerfile');
    expect(created.workerJobId).toBe('88888888-8888-4888-8888-888888888801');
    expect(created.status).toBe('queued');

    // Authorized GET /executions/:executionId succeeds
    const fetched = await service.getExecution(USER_ADMIN_A, created.executionId);
    expect(fetched.executionId).toBe(created.executionId);
    expect(fetched.testTargets).toEqual(['tests/test_api.py']);

    // Foreign org gets 404
    await expect(
      service.getExecution(USER_ADMIN_B, created.executionId),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.listExecutions(USER_ADMIN_B, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
