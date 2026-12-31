import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { GenerationService } from './generation.service';
import { TEST_CATEGORIES } from './generation.types';
import { generateTestsFromContext } from './prompting';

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

function createFakeGenerationDb() {
  let seq = 1;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A, full_name: 'org-alpha/web-app' }];
  const analyses = [
    {
      id: ANALYSIS_A,
      organization_id: ORG_A,
      repository_id: REPO_A,
      conventions: {
        primaryLanguage: 'TypeScript',
        primaryTestFramework: 'vitest',
        quoteStyle: 'single',
        importStyle: 'esm',
        testFileSuffix: '.spec.ts',
        usesTypeScript: true,
        assertionLibrary: 'expect',
      },
      functions: [
        {
          name: 'calculateTotal',
          filePath: 'src/billing.ts',
          lineStart: 10,
          lineEnd: 24,
          params: ['items', 'taxRate'],
          isAsync: false,
          isExported: true,
          language: 'TypeScript',
          cyclomaticComplexity: 3,
        },
      ],
      classes: [
        {
          name: 'BillingService',
          filePath: 'src/billing.service.ts',
          lineStart: 1,
          lineEnd: 40,
          extendsName: null,
          methods: ['createInvoice', 'voidInvoice'],
          isExported: true,
          language: 'TypeScript',
        },
      ],
      endpoints: [
        {
          method: 'POST',
          path: '/invoices',
          handler: 'createInvoice',
          framework: 'NestJS',
          filePath: 'src/billing.controller.ts',
          line: 12,
        },
      ],
      models: [
        {
          name: 'invoices',
          kind: 'sql_table',
          fields: ['id', 'organization_id', 'amount_cents'],
          filePath: 'db/migrations/0002_billing.sql',
          line: 1,
        },
      ],
    },
  ];
  const generations: Array<Record<string, unknown>> = [];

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
    if (sql.startsWith('SELECT id, conventions, functions, classes, endpoints, models FROM repository_analyses')) {
      const found = analyses.find((a) => a.repository_id === values[0] || a.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO test_generations')) {
      const row = {
        id: `99999999-9999-4999-8999-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        analysis_id: values[2],
        created_by: values[3],
        categories: JSON.parse(String(values[4])),
        framework: values[5],
        language: values[6],
        status: values[7],
        validation_status: values[8],
        validation_issues: JSON.parse(String(values[9])),
        validation_pipeline: JSON.parse(String(values[10])),
        assertion_basis: JSON.parse(String(values[11])),
        conventions_used: JSON.parse(String(values[12])),
        generated_tests: JSON.parse(String(values[13])),
        created_at: new Date(),
        updated_at: new Date(),
      };
      generations.unshift(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM test_generations')) {
      if (sql.includes('WHERE id = $1')) {
        const found = generations.find(
          (g) => g.id === values[0] && g.repository_id === values[1] && g.organization_id === values[2],
        );
        return makeResult((found ? [found] : []) as unknown as T[]);
      }
      return makeResult(
        generations.filter((g) => g.repository_id === values[0] && g.organization_id === values[1]) as unknown as T[],
      );
    }
    if (sql.startsWith('UPDATE test_generations')) {
      const found = generations.find((g) => g.id === values[0]);
      if (found) {
        found.status = values[1];
        found.generated_tests = JSON.parse(String(values[2]));
        found.updated_at = new Date();
      }
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    throw new Error(`Unhandled SQL in generation.spec: ${sql}`);
  };

  return { service: { query } as unknown as DatabaseService, generations };
}

describe('Test generation API & prompting (T048-T049)', () => {
  it('generates valid framework-compatible tests across all 9 categories with assertion basis', () => {
    const out = generateTestsFromContext({
      repositoryName: 'org-alpha/web-app',
      categories: [...TEST_CATEGORIES],
      conventions: {
        primaryLanguage: 'Python',
        primaryTestFramework: 'pytest',
        quoteStyle: 'double',
        importStyle: 'python',
        testFileSuffix: '_test.py',
        usesTypeScript: false,
        assertionLibrary: 'assert',
      },
      functions: [
        {
          name: 'compute_score',
          filePath: 'app/scoring.py',
          lineStart: 1,
          lineEnd: 10,
          params: ['values'],
          isAsync: false,
          isExported: true,
          language: 'Python',
          cyclomaticComplexity: 2,
        },
      ],
      classes: [],
      endpoints: [],
      models: [],
    });

    expect(out.conventionsUsed.reusedFromAnalysis).toBe(true);
    expect(out.conventionsUsed.framework).toBe('pytest');
    expect(out.validationStatus).toBe('valid');
    expect(out.generatedTests).toHaveLength(9);
    for (const tc of out.generatedTests) {
      expect(tc.assertionBasis.length).toBeGreaterThan(10);
      expect(tc.validationStatus).toBe('valid');
    }
  });

  it('persists generations, supports approval/rejection review, and enforces RBAC & isolation', async () => {
    const db = createFakeGenerationDb();
    const orgs = new OrganizationsService(db.service);
    const service = new GenerationService(db.service, orgs);

    await expect(
      service.generateTests(USER_VIEWER_A, REPO_A, { categories: ['unit'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const created = await service.generateTests(USER_ADMIN_A, REPO_A, {
      categories: [...TEST_CATEGORIES],
    });
    expect(created.framework).toBe('vitest');
    expect(created.analysisId).toBe(ANALYSIS_A);
    expect(created.validationStatus).toBe('valid');
    expect(created.generatedTests).toHaveLength(9);
    expect(created.generatedTests.find((t) => t.category === 'db-validation')?.assertionBasis).toContain(
      'invoices',
    );
    expect(created.generatedTests.find((t) => t.category === 'api')?.assertionBasis).toContain(
      'POST /invoices',
    );

    const reviewed = await service.reviewGeneration(USER_ADMIN_A, REPO_A, created.id, {
      status: 'approved',
      testId: created.generatedTests[0].id,
    });
    expect(reviewed.generatedTests[0].reviewStatus).toBe('approved');

    await expect(service.listGenerations(USER_ADMIN_B, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
