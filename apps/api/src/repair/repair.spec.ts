import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { vi } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { analyzeTestFailure } from './analysis';
import type { RepairApprovalService } from './approval/repair-approval.service';
import { classifyTestFailure } from './classification';
import { RepairService } from './repair.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const EXEC_A = '77777777-7777-4777-8777-777777777701';
const PROPOSAL_A = '88888888-8888-4888-8888-888888888801';
const EXEC_RERUN = '77777777-7777-4777-8777-777777777799';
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
  const artifacts = [
    {
      execution_id: EXEC_A,
      organization_id: ORG_A,
      name: 'test_checkout.py.log',
      artifact_type: 'log',
      content_text: 'AssertionError in test_checkout_total: cart total returned 95 instead of 100',
    },
  ];
  const codeNodes = [
    {
      repository_id: REPO_A,
      organization_id: ORG_A,
      node_type: 'function',
      name: 'test_checkout_total',
      qualified_name: 'tests.test_checkout.test_checkout_total',
      file_path: 'tests/test_checkout.py',
      line_start: 14,
      line_end: 22,
      language: 'python',
    },
  ];
  const proposals: Array<Record<string, unknown>> = [];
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
    if (sql.startsWith('SELECT branch FROM test_executions')) {
      const e = executions.find((x) => x.id === values[0]);
      return makeResult((e ? [{ branch: e.branch }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT name, artifact_type, content_text FROM execution_artifacts')) {
      const found = artifacts.filter(
        (a) => a.execution_id === values[0] && a.organization_id === values[1],
      );
      return makeResult(found as unknown as T[]);
    }
    if (sql.startsWith('SELECT node_type, name, qualified_name')) {
      const fileSearch = String(values[2] ?? '').toLowerCase();
      const tokenSearch = String(values[3] ?? '').toLowerCase();
      const found = codeNodes.filter(
        (n) =>
          n.repository_id === values[0] &&
          n.organization_id === values[1] &&
          ((fileSearch && n.file_path.toLowerCase().includes(fileSearch)) ||
            (tokenSearch && n.name.toLowerCase().includes(tokenSearch))),
      );
      return makeResult(found as unknown as T[]);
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
    if (sql.startsWith('SELECT tr.*, rar.rerun_execution_id, rar.relevant_tests FROM test_repairs tr')) {
      if (sql.includes('WHERE tr.id = $1')) {
        const found = repairs.find((r) => r.id === values[0]);
        if (!found) return makeResult([] as unknown as T[]);
        const prop = proposals.find((p) => p.id === found.approval_proposal_id);
        return makeResult([
          {
            ...found,
            rerun_execution_id: prop?.rerun_execution_id ?? null,
            relevant_tests: prop?.relevant_tests ?? null,
          },
        ] as unknown as T[]);
      }
      const found = repairs
        .filter((r) => r.repository_id === values[0] && r.organization_id === values[1])
        .map((r) => {
          const prop = proposals.find((p) => p.id === r.approval_proposal_id);
          return {
            ...r,
            rerun_execution_id: prop?.rerun_execution_id ?? null,
            relevant_tests: prop?.relevant_tests ?? null,
          };
        });
      return makeResult(found as unknown as T[]);
    }
    if (sql.startsWith("UPDATE test_repairs SET status = 'approved_pending_rerun'")) {
      const found = repairs.find((r) => r.id === values[0]);
      if (found) {
        found.status = 'approved_pending_rerun';
        found.merge_status = 'review_required';
        found.auto_merge = false;
        found.approval_proposal_id = values[1];
        found.patch_diff = values[2];
        found.decided_by = values[3];
        found.decision_note = values[4];
        found.decided_at = new Date().toISOString();
      }
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith("UPDATE test_repairs SET status = 'rejected'")) {
      const found = repairs.find((r) => r.id === values[0]);
      if (found) {
        found.status = 'rejected';
        found.merge_status = 'never_auto_merged';
        found.auto_merge = false;
        found.decided_by = values[1];
        found.decision_note = values[2];
        found.decided_at = new Date().toISOString();
      }
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    return makeResult([] as unknown as T[]);
  };

  return { query, proposals };
}

function createMockApprovalService(proposals: Array<Record<string, unknown>>) {
  const createProposal = vi.fn(
    async (_userId: string, _repoId: string, input: Record<string, unknown>) => {
      const proposal = {
        id: PROPOSAL_A,
        proposalId: PROPOSAL_A,
        reviewPatch: `--- a/${String(input.filePath)}\n+++ b/${String(input.filePath)}\n@@ -1,1 +1,1 @@\n-old\n+new`,
        relevantTests: Array.isArray(input.relevantTests) ? input.relevantTests : [],
        rerun_execution_id: null,
        relevant_tests: Array.isArray(input.relevantTests) ? input.relevantTests : [],
      };
      proposals.push(proposal);
      return proposal;
    },
  );
  const approveProposal = vi.fn(
    async (_userId: string, proposalId: string, input: Record<string, unknown>) => {
      const found = proposals.find((p) => p.id === proposalId);
      const relevantTests = Array.isArray(input.relevantTests) ? input.relevantTests : [];
      if (found) {
        found.rerun_execution_id = EXEC_RERUN;
        found.relevant_tests = relevantTests;
      }
      return {
        id: proposalId,
        proposalId,
        status: 'approved_pending_rerun',
        mergeStatus: 'never_auto_merged',
        autoMerge: false,
        rerunExecutionId: EXEC_RERUN,
        relevantTests,
        reviewPatch: String(found?.reviewPatch ?? '--- a/file\n+++ b/file'),
      };
    },
  );
  const rejectProposal = vi.fn(async (_userId: string, proposalId: string) => ({
    id: proposalId,
    proposalId,
    status: 'rejected',
    mergeStatus: 'never_auto_merged',
    autoMerge: false,
  }));

  return {
    service: {
      createProposal,
      approveProposal,
      rejectProposal,
    } as unknown as RepairApprovalService,
    createProposal,
    approveProposal,
    rejectProposal,
  };
}

describe('Repair analysis, classification, and endpoints (T104-T106, TEA-26)', () => {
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

  it('loads artifact and knowledge-graph context automatically when source is omitted', async () => {
    const fakeDb = createFakeRepairDb();
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const approval = createMockApprovalService(fakeDb.proposals);
    const service = new RepairService(
      fakeDb as unknown as DatabaseService,
      orgs,
      approval.service,
    );

    const repair = await service.createRepairForFailedTest(
      USER_ADMIN,
      EXEC_A,
      'test_checkout_total',
      {},
    );
    expect(repair.classification).toBe('bug');
    expect(repair.diagnosis.sourceContextOrigin).toBe('artifact');
    expect(repair.diagnosis.sourceExcerpt).toContain('cart total returned 95');
    expect(
      repair.evidence.some((item) => item.summary.includes('repository knowledge graph')),
    ).toBe(true);
  });

  it('creates, approves with proposal & re-run, rejects safely, and forbids auto-merge', async () => {
    const fakeDb = createFakeRepairDb();
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const approval = createMockApprovalService(fakeDb.proposals);
    const service = new RepairService(
      fakeDb as unknown as DatabaseService,
      orgs,
      approval.service,
    );

    await expect(
      service.createRepairForFailedTest(USER_VIEWER, EXEC_A, 'test_checkout_total', {}),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.createRepairForFailedTest(USER_ADMIN, EXEC_A, 'test_checkout_total', {
        autoMerge: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const repair = await service.createRepairForFailedTest(
      USER_ADMIN,
      EXEC_A,
      'test_login_selector',
      { testContent: 'expect(result).toEqual(expectedValue);' },
    );
    expect(repair.classification).toBe('broken_test');
    expect(repair.autoMerge).toBe(false);
    expect(repair.patchDiff).toContain('---');
    expect(repair.diagnosis.sourceContextOrigin).toBe('provided');

    await expect(
      service.approveRepair(USER_ADMIN, repair.repairId, { autoMerge: true }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const loaded = await service.getRepair(USER_ADMIN, repair.repairId);
    expect(loaded.id).toBe(repair.id);

    const approved = await service.approveRepair(USER_ADMIN, repair.repairId, {
      note: 'Looks good for re-run',
    });
    expect(approved.status).toBe('approved_pending_rerun');
    expect(approved.autoMerge).toBe(false);
    expect(approved.mergeStatus).toBe('review_required');
    expect(approved.approvalProposalId).toBe(PROPOSAL_A);
    expect(approved.rerunExecutionId).toBe(EXEC_RERUN);
    expect(approval.createProposal).toHaveBeenCalledTimes(1);
    expect(approval.approveProposal).toHaveBeenCalledTimes(1);

    // Approving an already approved repair is idempotent and does not trigger another re-run.
    const approvedAgain = await service.approveRepair(USER_ADMIN, repair.repairId, {});
    expect(approvedAgain.rerunExecutionId).toBe(EXEC_RERUN);
    expect(approval.approveProposal).toHaveBeenCalledTimes(1);

    // Create a second repair and explicitly reject it without triggering any re-run.
    const secondRepair = await service.createRepairForFailedTest(
      USER_ADMIN,
      EXEC_A,
      'test_checkout_total',
      { sourceContent: 'const total = 95;' },
    );
    await expect(
      service.rejectRepair(USER_VIEWER, secondRepair.repairId, { note: 'nope' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const rejected = await service.rejectRepair(USER_ADMIN, secondRepair.repairId, {
      note: 'Application bug — fix in product PR instead.',
    });
    expect(rejected.status).toBe('rejected');
    expect(rejected.autoMerge).toBe(false);
    expect(rejected.mergeStatus).toBe('never_auto_merged');
    expect(rejected.rerunExecutionId).toBeNull();
    expect(approval.approveProposal).toHaveBeenCalledTimes(1);

    await expect(service.approveRepair(USER_ADMIN, rejected.repairId, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );

    await expect(service.getRepair(USER_OUTSIDER, repair.repairId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.rejectRepair(USER_OUTSIDER, repair.repairId, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
