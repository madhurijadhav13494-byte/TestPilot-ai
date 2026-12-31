import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../../common/database';
import { OrganizationsService } from '../../organizations';
import { ImpactAnalysisService } from './impact-analysis.service';
import { analyzeImpact } from './impact-analyzer';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const ANALYSIS_A = '66666666-6666-4666-8666-000000000001';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeImpactDb() {
  let seq = 1;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [
    { id: REPO_A, organization_id: ORG_A, full_name: 'org-alpha/api', default_branch: 'main' },
  ];
  const impactRuns: Array<Record<string, unknown>> = [];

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

    if (sql.startsWith('SELECT changed_files FROM repository_events')) {
      return makeResult([
        { changed_files: ['src/auth/auth.service.ts'] },
      ] as unknown as T[]);
    }

    if (sql.startsWith('SELECT changed_files FROM repository_commits')) {
      return makeResult([] as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, functions, classes, endpoints, models, dependencies FROM repository_analyses')) {
      return makeResult([
        {
          id: ANALYSIS_A,
          functions: [
            {
              name: 'validateToken',
              filePath: 'src/auth/auth.service.ts',
              lineStart: 10,
              lineEnd: 20,
              params: ['token'],
              isAsync: true,
              isExported: true,
              language: 'TypeScript',
              cyclomaticComplexity: 3,
            },
          ],
          classes: [
            {
              name: 'AuthController',
              filePath: 'src/auth/auth.controller.ts',
              lineStart: 1,
              lineEnd: 40,
              extendsName: null,
              methods: ['login'],
              isExported: true,
              language: 'TypeScript',
            },
          ],
          endpoints: [
            {
              method: 'POST',
              path: '/auth/login',
              handler: 'login',
              framework: 'NestJS',
              filePath: 'src/auth/auth.controller.ts',
              line: 12,
            },
          ],
          models: [
            {
              name: 'sessions',
              kind: 'sql_table',
              fields: ['id', 'user_id'],
              filePath: 'db/migrations/0001_auth.sql',
              line: 1,
            },
          ],
          dependencies: [
            {
              fromFile: 'src/auth/auth.controller.ts',
              toModule: './auth.service',
              isInternal: true,
              resolvedPath: 'src/auth/auth.service',
            },
          ],
        },
      ] as unknown as T[]);
    }

    if (sql.startsWith('SELECT src.file_path AS source_file_path')) {
      return makeResult([
        {
          source_file_path: 'src/billing/billing.controller.ts',
          target_file_path: 'src/auth/auth.controller.ts',
          edge_type: 'depends_on',
        },
      ] as unknown as T[]);
    }

    if (sql.startsWith('SELECT generated_tests FROM test_generations')) {
      return makeResult([
        {
          generated_tests: [
            {
              title: 'rejects expired session token on login',
              category: 'negative',
              targetFile: 'src/auth/auth.service.ts',
            },
          ],
        },
      ] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO impact_analyses')) {
      const row = {
        id: `77777777-7777-4777-8777-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        analysis_id: values[2],
        requested_by: values[3],
        base_ref: values[4],
        head_ref: values[5],
        pr_number: values[6],
        changed_files: JSON.parse(String(values[7])),
        impacted_files: JSON.parse(String(values[8])),
        impacted_symbols: JSON.parse(String(values[9])),
        impacted_endpoints: JSON.parse(String(values[10])),
        impacted_models: JSON.parse(String(values[11])),
        impacted_tests: JSON.parse(String(values[12])),
        risk_score: values[13],
        risk_level: values[14],
        recommended_scope: values[15],
        summary: JSON.parse(String(values[16])),
        created_at: new Date().toISOString(),
      };
      impactRuns.unshift(row);
      return makeResult([row] as unknown as T[]);
    }

    if (sql.startsWith('SELECT * FROM impact_analyses WHERE repository_id = $1')) {
      const rows = impactRuns.filter(
        (r) => r.repository_id === values[0] && r.organization_id === values[1],
      );
      return makeResult(rows as unknown as T[]);
    }

    throw new Error(`Unexpected SQL in fake impact DB: ${sql}`);
  };

  return { db: { query } as unknown as DatabaseService, impactRuns };
}

describe('ImpactAnalysisService (T046)', () => {
  it('traces direct and transitive reverse dependencies, endpoints, symbols, models, and tests', () => {
    const result = analyzeImpact({
      changedFiles: ['src/auth/auth.service.ts', 'db/migrations/0001_auth.sql'],
      functions: [
        {
          name: 'validateToken',
          filePath: 'src/auth/auth.service.ts',
          lineStart: 1,
          lineEnd: 5,
          params: ['t'],
          isAsync: false,
          isExported: true,
          language: 'TypeScript',
          cyclomaticComplexity: 2,
        },
      ],
      classes: [],
      endpoints: [
        {
          method: 'POST',
          path: '/auth/login',
          handler: 'login',
          framework: 'NestJS',
          filePath: 'src/auth/auth.controller.ts',
          line: 10,
        },
      ],
      models: [
        {
          name: 'sessions',
          kind: 'sql_table',
          fields: ['id'],
          filePath: 'db/migrations/0001_auth.sql',
          line: 1,
        },
      ],
      dependencies: [
        {
          fromFile: 'src/auth/auth.controller.ts',
          toModule: './auth.service',
          isInternal: true,
          resolvedPath: 'src/auth/auth.service',
        },
      ],
      graphEdges: [
        {
          sourceFilePath: 'src/billing/billing.controller.ts',
          targetFilePath: 'src/auth/auth.controller.ts',
          edgeType: 'depends_on',
        },
      ],
      generatedTests: [
        {
          title: 'handles invalid token',
          category: 'negative',
          targetFile: 'src/auth/auth.service.ts',
        },
      ],
    });

    expect(result.changedFiles).toEqual([
      'db/migrations/0001_auth.sql',
      'src/auth/auth.service.ts',
    ]);
    expect(result.impactedFiles.map((f) => f.path)).toContain('src/auth/auth.controller.ts');
    expect(result.impactedFiles.map((f) => f.path)).toContain(
      'src/billing/billing.controller.ts',
    );
    expect(result.impactedEndpoints).toHaveLength(1);
    expect(result.impactedEndpoints[0].path).toBe('/auth/login');
    expect(result.impactedModels).toHaveLength(1);
    expect(result.impactedTests.map((t) => t.target)).toContain('handles invalid token');
    expect(result.riskScore).toBeGreaterThanOrEqual(50);
    expect(['high', 'critical']).toContain(result.riskLevel);
  });

  it('persists impact analyses from stored events & graph data, enforces RBAC and isolation', async () => {
    const { db } = createFakeImpactDb();
    const orgsService = new OrganizationsService(db);
    const service = new ImpactAnalysisService(db, orgsService);

    // Derive changedFiles automatically from stored repository events when omitted
    const created = await service.runImpactAnalysis(USER_ADMIN_A, REPO_A, {
      baseRef: 'main',
      headRef: 'feat/auth-hardening',
      prNumber: 12,
    });

    expect(created.changedFiles).toEqual(['src/auth/auth.service.ts']);
    expect(created.summary.transitiveDependentsCount).toBeGreaterThanOrEqual(2);
    expect(created.impactedEndpoints[0]).toMatchObject({ method: 'POST', path: '/auth/login' });
    expect(created.impactedTests.map((t) => t.target)).toContain(
      'rejects expired session token on login',
    );

    const listed = await service.listImpactAnalyses(USER_ADMIN_A, REPO_A);
    expect(listed.impactAnalyses).toHaveLength(1);

    // RBAC: viewer cannot run impact analysis
    await expect(
      service.runImpactAnalysis(USER_VIEWER_A, REPO_A, { changedFiles: ['src/index.ts'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Cross-org isolation: org B admin gets 404
    await expect(
      service.runImpactAnalysis(USER_ADMIN_B, REPO_A, { changedFiles: ['src/index.ts'] }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.listImpactAnalyses(USER_ADMIN_B, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
