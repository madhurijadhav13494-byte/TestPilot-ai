import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../../common/database';
import { OrganizationsService } from '../../organizations';
import { GenerationReviewService } from './review.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const GEN_A = '99999999-9999-4999-8999-999999999901';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeReviewDb() {
  let seq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A, full_name: 'org-alpha/web-app' }];
  const generations: Array<Record<string, unknown>> = [
    {
      id: GEN_A,
      organization_id: ORG_A,
      repository_id: REPO_A,
      status: 'validated',
      validation_status: 'valid',
      assertion_basis: [
        { testId: 't-1', oracleSources: ['existing_behavior', 'independent_oracle'] },
      ],
      generated_tests: [
        {
          id: 't-1',
          category: 'unit',
          title: 'unit test 1',
          filePath: 'src/a.unit.spec.ts',
          framework: 'vitest',
          language: 'TypeScript',
          targetSymbol: 'fnA',
          assertionBasis: 'Function fnA',
          validationStatus: 'valid',
          validationIssues: [],
          reviewStatus: 'pending',
          code: "expect('fnA').toBe('fnA');",
        },
        {
          id: 't-2',
          category: 'api',
          title: 'api test 2',
          filePath: 'src/a.api.spec.ts',
          framework: 'vitest',
          language: 'TypeScript',
          targetSymbol: 'GET /a',
          assertionBasis: 'Endpoint GET /a',
          validationStatus: 'valid',
          validationIssues: [],
          reviewStatus: 'pending',
          code: "expect('GET').toBe('GET');",
        },
      ],
    },
  ];
  const saved: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, full_name FROM repositories')) {
      const found = repos.find((r) => r.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, repository_id, status, validation_status')) {
      const found = generations.find(
        (g) => g.id === values[0] && g.repository_id === values[1] && g.organization_id === values[2],
      );
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('UPDATE test_generations')) {
      const found = generations.find((g) => g.id === values[0]);
      if (found) {
        found.status = values[1];
        found.generated_tests = JSON.parse(String(values[2]));
      }
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT test_case_id FROM repository_saved_tests')) {
      return makeResult(
        saved
          .filter((s) => s.generation_id === values[0] && s.repository_id === values[1])
          .map((s) => ({ test_case_id: s.test_case_id })) as unknown as T[],
      );
    }
    if (sql.startsWith('INSERT INTO repository_saved_tests')) {
      const existing = saved.find(
        (s) => s.generation_id === values[2] && s.test_case_id === values[3],
      );
      const row = {
        id: existing?.id ?? `55555555-5555-4555-8555-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        generation_id: values[2],
        test_case_id: values[3],
        category: values[4],
        title: values[5],
        file_path: values[6],
        framework: values[7],
        language: values[8],
        target_symbol: values[9],
        assertion_basis: JSON.parse(String(values[10])),
        code: values[11],
        review_status: 'approved',
        approved_by: values[12],
        saved_by: values[12],
        created_at: new Date(),
        updated_at: new Date(),
      };
      if (!existing) saved.push(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM repository_saved_tests')) {
      return makeResult(
        saved.filter((s) => s.generation_id === values[0] && s.repository_id === values[1]) as unknown as T[],
      );
    }
    throw new Error(`Unhandled SQL in review.spec: ${sql}`);
  };

  return { service: { query } as unknown as DatabaseService, saved };
}

describe('Generation review & approved-only save (T052)', () => {
  it('approves/rejects tests, saves ONLY approved tests, and enforces RBAC and tenant isolation', async () => {
    const db = createFakeReviewDb();
    const orgs = new OrganizationsService(db.service);
    const review = new GenerationReviewService(db.service, orgs);

    // Initially cannot save because nothing is approved
    await expect(review.saveApprovedTests(USER_ADMIN_A, REPO_A, GEN_A)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    // Viewer cannot approve
    await expect(
      review.setDecision(USER_VIEWER_A, REPO_A, GEN_A, 'approved', { testId: 't-1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Approve t-1, reject t-2 with comments
    await review.setDecision(USER_ADMIN_A, REPO_A, GEN_A, 'approved', {
      testId: 't-1',
      comment: 'Looks solid and deterministic',
    });
    const queue = await review.setDecision(USER_ADMIN_A, REPO_A, GEN_A, 'rejected', {
      testId: 't-2',
      reason: 'Weak expectation',
    });
    expect(queue.counts).toMatchObject({ total: 2, pending: 0, approved: 1, rejected: 1 });
    expect(queue.assertionBasisRecords).toHaveLength(1);
    expect(queue.assertionBasisRecords[0]).toMatchObject({
      testId: 't-1',
      oracleSources: ['existing_behavior', 'independent_oracle'],
    });
    expect(queue.tests.find((t) => t.id === 't-1')?.reviewComment).toBe(
      'Looks solid and deterministic',
    );
    expect(queue.tests.find((t) => t.id === 't-2')?.reviewComment).toBe('Weak expectation');

    // Explicitly trying to save rejected t-2 must fail with 400
    await expect(
      review.saveApprovedTests(USER_ADMIN_A, REPO_A, GEN_A, { testIds: ['t-2'] }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Saving approved stores ONLY t-1 and skips t-2
    const saved = await review.saveApprovedTests(USER_ADMIN_A, REPO_A, GEN_A);
    expect(saved.savedCount).toBe(1);
    expect(saved.skippedUnapprovedCount).toBe(1);
    expect(saved.savedTests[0].testCaseId).toBe('t-1');
    expect(saved.savedTests[0].reviewStatus).toBe('approved');
    expect(saved.savedTests[0].assertionBasis).toHaveProperty('oracleSources');

    // Cross-org access denied with 404
    await expect(review.getReviewQueue(USER_ADMIN_B, REPO_A, GEN_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
