import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../../common/config';
import type { DatabaseService } from '../../common/database';
import { OrganizationsService } from '../../organizations';
import { ExecutionArtifactsService } from './artifacts.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const EXEC_A = '77777777-7777-4777-8777-000000000001';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeArtifactsDb() {
  let artSeq = 0;
  let histSeq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const executions = [
    { id: EXEC_A, organization_id: ORG_A, repository_id: REPO_A },
  ];
  const artifacts: Array<Record<string, unknown>> = [];
  const history: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, repository_id FROM test_executions')) {
      const found = executions.find((e) => e.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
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
    if (sql.startsWith('SELECT * FROM execution_artifacts WHERE execution_id = $1')) {
      return makeResult(
        artifacts.filter((a) => a.execution_id === values[0] && a.organization_id === values[1]) as unknown as T[],
      );
    }
    if (sql.startsWith('SELECT * FROM execution_artifacts WHERE id = $1')) {
      const found = artifacts.find(
        (a) => a.id === values[0] && a.execution_id === values[1] && a.organization_id === values[2],
      );
      return makeResult((found ? [found] : []) as unknown as T[]);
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
    if (sql.startsWith('SELECT * FROM execution_history WHERE execution_id = $1')) {
      return makeResult(
        history.filter((h) => h.execution_id === values[0] && h.organization_id === values[1]) as unknown as T[],
      );
    }
    throw new Error(`Unhandled SQL in artifacts.spec: ${sql}`);
  };

  return { db: { query } as unknown as DatabaseService, artifacts, history };
}

describe('ExecutionArtifactsService (T062)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'teatpilot-artifacts-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('stores artifacts safely on disk + DB, records history, and enforces cross-org 404 isolation', async () => {
    const { db } = createFakeArtifactsDb();
    const orgs = new OrganizationsService(db);
    const config = {
      get: (key: string) => (key === 'ARTIFACTS_DIR' ? tempDir : undefined),
    } as unknown as ConfigService<EnvConfig, true>;

    const service = new ExecutionArtifactsService(db, config, orgs);

    const stored = await service.storeArtifact({
      executionId: EXEC_A,
      organizationId: ORG_A,
      repositoryId: REPO_A,
      name: '../../evil/junit-report.xml',
      artifactType: 'junit',
      content: '<testsuite tests="1" failures="0"></testsuite>',
      metadata: { suite: 'unit' },
    });

    expect(stored.storageKey).toBeTruthy();
    expect(stored.storageKey).not.toContain('..');
    expect(readFileSync(join(tempDir, stored.storageKey!), 'utf8')).toContain('<testsuite');

    await service.recordHistoryEvent({
      executionId: EXEC_A,
      organizationId: ORG_A,
      repositoryId: REPO_A,
      eventType: 'completed',
      status: 'completed',
      actorType: 'worker',
      actorId: 'worker-1',
      message: 'All tests passed',
    });

    const list = await service.listArtifacts(USER_ADMIN_A, EXEC_A);
    expect(list.artifacts).toHaveLength(1);
    const single = await service.getArtifact(USER_ADMIN_A, EXEC_A, stored.artifactId);
    expect(single.contentText).toContain('<testsuite');

    const hist = await service.listHistory(USER_ADMIN_A, EXEC_A);
    expect(hist.history).toHaveLength(1);
    expect(hist.history[0].eventType).toBe('completed');

    // Cross-org isolation
    await expect(service.listArtifacts(USER_ADMIN_B, EXEC_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.getArtifact(USER_ADMIN_B, EXEC_A, stored.artifactId),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.listHistory(USER_ADMIN_B, EXEC_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
