import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../common/database';
import type { ExecutionService } from '../../execution';
import { OrganizationsService } from '../../organizations';
import { generateUnifiedReviewPatch } from './patch-generator';
import { RepairApprovalService } from './repair-approval.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const EXEC_RERUN = '77777777-7777-4777-8777-000000000099';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

describe('RepairApprovalService (T107)', () => {
  it('generates a unified review patch, re-runs relevant tests, and never auto-merges', async () => {
    let seq = 0;
    const rows: Array<Record<string, unknown>> = [];

    const db = {
      query: async <T extends QueryResultRow = QueryResultRow>(
        text: string,
        values: unknown[] = [],
      ): Promise<QueryResult<T>> => {
        const sql = text.replace(/\s+/g, ' ').trim();
        if (sql.startsWith('SELECT om.role FROM organization_members')) {
          const role = values[1] === USER_VIEWER ? 'viewer' : 'admin';
          return makeResult([{ role }] as unknown as T[]);
        }
        if (sql.startsWith('SELECT id, organization_id, default_branch FROM repositories')) {
          return makeResult([
            { id: REPO_A, organization_id: ORG_A, default_branch: 'main' },
          ] as unknown as T[]);
        }
        if (sql.startsWith('INSERT INTO repair_approval_requests')) {
          const row = {
            id: `88888888-8888-4888-8888-${String(++seq).padStart(12, '0')}`,
            organization_id: values[0],
            repository_id: values[1],
            source_execution_id: values[2],
            rerun_execution_id: null,
            created_by: values[3],
            decided_by: null,
            title: values[4],
            file_path: values[5],
            branch: values[6],
            rationale: values[7],
            original_content: values[8],
            proposed_content: values[9],
            review_patch: values[10],
            relevant_tests: JSON.parse(String(values[11])),
            status: 'pending_review',
            merge_status: 'never_auto_merged',
            auto_merge: false,
            decision_note: null,
            decided_at: null,
            created_at: new Date(),
            updated_at: new Date(),
          };
          rows.push(row);
          return makeResult([row] as unknown as T[]);
        }
        if (sql.startsWith('SELECT * FROM repair_approval_requests WHERE id = $1')) {
          const found = rows.find((r) => r.id === values[0]);
          return makeResult((found ? [found] : []) as unknown as T[]);
        }
        if (sql.startsWith('UPDATE repair_approval_requests SET status = \'approved_pending_rerun\'')) {
          const found = rows.find((r) => r.id === values[0])!;
          found.status = 'approved_pending_rerun';
          found.merge_status = 'never_auto_merged';
          found.auto_merge = false;
          found.review_patch = values[1];
          found.relevant_tests = JSON.parse(String(values[2]));
          found.rerun_execution_id = values[3];
          found.decided_by = values[4];
          found.decision_note = values[5];
          found.decided_at = new Date();
          return makeResult([found] as unknown as T[]);
        }
        return makeResult([] as unknown as T[]);
      },
    } as unknown as DatabaseService;

    const createExecution = vi.fn().mockResolvedValue({ executionId: EXEC_RERUN });
    const executionService = { createExecution } as unknown as ExecutionService;
    const orgsService = new OrganizationsService(db);
    const service = new RepairApprovalService(db, orgsService, executionService);

    await expect(
      service.createProposal(USER_VIEWER, REPO_A, {
        title: 'Fix assertion',
        filePath: 'tests/auth.spec.ts',
        originalContent: 'expect(1).toBe(2)',
        proposedContent: 'expect(1).toBe(1)',
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.createProposal(USER_ADMIN, REPO_A, {
        title: 'Fix assertion',
        filePath: 'tests/auth.spec.ts',
        originalContent: 'expect(1).toBe(2)',
        proposedContent: 'expect(1).toBe(1)',
        autoMerge: true,
      }),
    ).rejects.toThrow(BadRequestException);

    const created = await service.createProposal(USER_ADMIN, REPO_A, {
      title: 'Update stale expected status code',
      filePath: 'tests/auth.spec.ts',
      branch: 'develop',
      rationale: 'Endpoint now returns 201 on register',
      originalContent: 'expect(status).toBe(200);',
      proposedContent: 'expect(status).toBe(201);',
      relevantTests: ['tests/auth.spec.ts'],
    });

    expect(created.autoMerge).toBe(false);
    expect(created.mergeStatus).toBe('never_auto_merged');
    expect(created.reviewPatch).toContain('--- a/tests/auth.spec.ts');
    expect(created.reviewPatch).toContain('-expect(status).toBe(200);');
    expect(created.reviewPatch).toContain('+expect(status).toBe(201);');

    await expect(
      service.approveProposal(USER_ADMIN, created.proposalId, { autoMerge: true }),
    ).rejects.toThrow(BadRequestException);

    const approved = await service.approveProposal(USER_ADMIN, created.proposalId, {
      note: 'Looks good, re-run auth suite',
    });

    expect(approved.status).toBe('approved_pending_rerun');
    expect(approved.autoMerge).toBe(false);
    expect(approved.mergeStatus).toBe('never_auto_merged');
    expect(approved.rerunExecutionId).toBe(EXEC_RERUN);
    expect(createExecution).toHaveBeenCalledWith(USER_ADMIN, REPO_A, {
      branch: 'develop',
      testTargets: ['tests/auth.spec.ts'],
      language: undefined,
      framework: undefined,
    });
  });

  it('produces valid unified diff headers', () => {
    const patch = generateUnifiedReviewPatch('/src/a.ts', 'const a = 1;', 'const a = 2;');
    expect(patch).toBe('--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,1 @@\n-const a = 1;\n+const a = 2;');
  });
});
