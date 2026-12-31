import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { analyzeTestFailure } from './analysis';
import { classifyTestFailure } from './classification';
import { RepairService } from './repair.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const EXEC_A = '77777777-7777-4777-8777-777777777701';
const USER_ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_OUTSIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeRepairDb() {
  let seq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER, role: 'viewer' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A }];
  const executions = [
    {
      id: EXEC_A,
      organization_id: ORG_A,
      repository_id: REPO_A,
      branch: 'main',
      framework: 'pytest',
      status: 'failed',
      error: 'AssertionError: expected 100 got 95',
      logs: ['pytest started', '1 failed, 0 passed'],
      test_results: [
        {
          name: 'test_checkout_total',
          file: 'tests/test_checkout.py',
          status: 'failed',
          durationMs: 42,
          errorMessage: 'AssertionError: expected 100 got 95',
          stackTrace: 'File "tests/test_checkout.py", line 18\nAssertionError: expected 100 got 95',
        },
        {
          name: 'test_login_selector',
          file: 'tests/login.spec.ts',
          status: 'failed',
          durationMs: 120,
          errorMessage: 'locator strict mode violation: selector not found in DOM',
          stackTrace: 'tests/login.spec.ts:24:5',
        },
      ],
      stack_traces: [],
    },
  ];
  const repairs: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, repository_id, branch, framework')) {
      const e = executions.find((x) => x.id === values[0]);
      return makeResult((e ? [e] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id FROM repositories')) {
      const r = repos.find((x) => x.id === values[0]);
      return makeResult((r ? [r] : []) as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO test_repairs')) {
      seq += 1;
      const now = new Date().toISOString();
      const row: Record<string, unknown> = {
        id: `99999999-9999-4999-8999-99999999990${seq}`,
        organization_id: values[0],
        repository_id: values[1],
        execution_id: values[2],
        approval_proposal_id: null,
        created_by: values[3],
        decided_by: null,
        test_id: values[4],
        test_name: values[5],
        file_path: values[6],
        line_number: values[7],
        classification: values[8],
        confidence: values[9],
        status: 'proposed',
        merge_status: 'never_auto_merged',
        auto_merge: false,
        diagnosis: JSON.parse(String(values[10])),
        evidence: JSON.parse(String(values[11])),
        incorrect_assumptions: JSON.parse(String(values[12])),
        original_content: values[13],
        proposed_content: values[14],
        patch_diff: values[15],
        decision_note: null,
        decided_at: null,
        created_at: now,
        updated_at: now,
      };
      repairs.push(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM test_repairs WHERE id = $1')) {
      const found = repairs.find((r) => r.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM test_repairs WHERE repository_id')) {
      const found = repairs.filter(
        (r) => r.repository_id === values[0] && r.organization_id === values[1],
      );
      return makeResult(found as unknown as T[]);
    }
    if (sql.startsWith('UPDATE test_repairs')) {
      const found = repairs.find((r) => r.id === values[0]);
      if (found) {
        found.status = 'approved_pending_rerun';
        found.merge_status = 'review_required';
        found.auto_merge = false;
        found.decided_by = values[1];
        found.decision_note = values[2];
        found.decided_at = new Date().toISOString();
      }
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    return makeResult([] as unknown as T[]);
  };

  return { query };
}

describe('Repair analysis, classification, and endpoints (T104-T106)', () => {
  it('classifies application bugs, broken tests, and environment failures with evidence', () => {
    const bugAnalysis = analyzeTestFailure({
      testName: 'test_total',
      filePath: 'src/cart.ts',
      errorMessage: 'TypeError: Cannot read properties of undefined (reading total)',
      stackTrace: 'src/cart.ts:22:10',
      logs: ['running test_total'],
      sourceContent: 'const x = cart.total;',
    });
    expect(classifyTestFailure(bugAnalysis).classification).toBe('bug');
    expect(bugAnalysis.incorrectAssumptions.some((a) => a.kind === 'missing_null_guard')).toBe(true);

    const brokenAnalysis = analyzeTestFailure({
      testName: 'test_modal',
      filePath: 'e2e/modal.spec.ts',
      errorMessage: 'locator strict mode violation: selector not found in DOM',
      stackTrace: 'e2e/modal.spec.ts:15:3',
      logs: ['playwright click failed'],
    });
    expect(classifyTestFailure(brokenAnalysis).classification).toBe('broken_test');
    expect(brokenAnalysis.incorrectAssumptions.some((a) => a.kind === 'stale_selector')).toBe(true);

    const envAnalysis = analyzeTestFailure({
      testName: 'test_db_ping',
      filePath: 'tests/db.spec.ts',
      errorMessage: 'connect ECONNREFUSED 127.0.0.1:5432',
      stackTrace: null,
      logs: ['Error: ECONNREFUSED', '503 service unavailable'],
    });
    expect(classifyTestFailure(envAnalysis).classification).toBe('environment');
    expect(envAnalysis.evidence.some((e) => e.type === 'environment')).toBe(true);
  });

  it('creates, reads, and approves repairs with human review and never auto-merges', async () => {
    const fakeDb = createFakeRepairDb();
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const service = new RepairService(fakeDb as unknown as DatabaseService, orgs);

    await expect(
      service.createRepairForFailedTest(USER_VIEWER, EXEC_A, 'test_checkout_total', {}),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const repair = await service.createRepairForFailedTest(
      USER_ADMIN,
      EXEC_A,
      'test_login_selector',
      { testContent: 'expect(result).toEqual(expectedValue);' },
    );
    expect(repair.classification).toBe('broken_test');
    expect(repair.autoMerge).toBe(false);
    expect(repair.patchDiff).toContain('---');

    const loaded = await service.getRepair(USER_ADMIN, repair.repairId);
    expect(loaded.id).toBe(repair.id);

    const approved = await service.approveRepair(USER_ADMIN, repair.repairId, {
      note: 'Looks good for re-run',
    });
    expect(approved.status).toBe('approved_pending_rerun');
    expect(approved.autoMerge).toBe(false);
    expect(approved.mergeStatus).toBe('review_required');

    await expect(service.getRepair(USER_OUTSIDER, repair.repairId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
