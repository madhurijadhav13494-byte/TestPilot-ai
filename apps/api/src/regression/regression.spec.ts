import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { RegressionService } from './regression.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const ANALYSIS_A = '77777777-7777-4777-8777-777777777701';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeRegressionDb() {
  let seq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [
    { id: REPO_A, organization_id: ORG_A, full_name: 'org-alpha/api', default_branch: 'main' },
  ];
  const branches = [
    { repository_id: REPO_A, organization_id: ORG_A, name: 'main', head_sha: 'aaa111' },
    { repository_id: REPO_A, organization_id: ORG_A, name: 'develop', head_sha: 'bbb222' },
  ];
  const commits = [
    {
      sha: 'aaa111',
      branch: 'main',
      message: 'base commit',
      added_files: ['src/ui/footer.ts'],
      modified_files: [],
      removed_files: [],
      changed_files: ['src/ui/footer.ts'],
      committed_at: new Date('2026-12-30T10:00:00Z'),
    },
    {
      sha: 'bbb222',
      branch: 'develop',
      message: 'update auth token validation',
      added_files: [],
      modified_files: ['src/auth/token.ts'],
      removed_files: [],
      changed_files: ['src/auth/token.ts'],
      committed_at: new Date('2026-12-31T10:00:00Z'),
    },
  ];
  const analyses = [
    {
      id: ANALYSIS_A,
      functions: [
        {
          name: 'verifyToken',
          filePath: 'src/auth/token.ts',
          lineStart: 5,
          lineEnd: 25,
          params: ['token'],
          isAsync: false,
          isExported: true,
          cyclomaticComplexity: 3,
          language: 'TypeScript',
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
          line: 14,
        },
      ],
      dependencies: [
        {
          fromFile: 'src/auth/auth.controller.ts',
          toModule: './token',
          isInternal: true,
          resolvedPath: 'src/auth/token.ts',
        },
      ],
    },
  ];
  const nodes = [
    {
      id: 'n1',
      node_type: 'file',
      name: 'token.ts',
      qualified_name: 'src/auth/token.ts',
      file_path: 'src/auth/token.ts',
    },
    {
      id: 'n2',
      node_type: 'endpoint',
      name: 'POST /auth/login',
      qualified_name: 'POST /auth/login',
      file_path: 'src/auth/auth.controller.ts',
    },
    {
      id: 'n3',
      node_type: 'test',
      name: 'auth.controller.spec.ts',
      qualified_name: 'src/auth/auth.controller.spec.ts',
      file_path: 'src/auth/auth.controller.spec.ts',
    },
    {
      id: 'n4',
      node_type: 'test',
      name: 'footer.spec.ts',
      qualified_name: 'src/ui/footer.spec.ts',
      file_path: 'src/ui/footer.spec.ts',
    },
  ];
  const edges = [
    { source_node_id: 'n2', target_node_id: 'n1', edge_type: 'imports' },
    { source_node_id: 'n3', target_node_id: 'n2', edge_type: 'imports' },
  ];
  const savedTests = [
    {
      id: 'st-1',
      test_case_id: 'tc-1',
      category: 'api',
      title: 'validates POST /auth/login token contract',
      file_path: 'src/auth/auth.controller.spec.ts',
      target_symbol: 'POST /auth/login',
    },
    {
      id: 'st-2',
      test_case_id: 'tc-2',
      category: 'unit',
      title: 'renders footer copyright text',
      file_path: 'src/ui/footer.spec.ts',
      target_symbol: 'Footer',
    },
  ];
  const selections: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('SELECT id, organization_id, full_name, default_branch FROM repositories')) {
      const found = repos.find((r) => r.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT name, head_sha FROM repository_branches')) {
      return makeResult(branches as unknown as T[]);
    }
    if (sql.startsWith('SELECT sha, branch, message')) {
      return makeResult(commits as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, functions, classes, endpoints, dependencies FROM repository_analyses')) {
      return makeResult(analyses as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, node_type, name, qualified_name, file_path FROM code_nodes')) {
      return makeResult(nodes as unknown as T[]);
    }
    if (sql.startsWith('SELECT source_node_id, target_node_id, edge_type FROM code_edges')) {
      return makeResult(edges as unknown as T[]);
    }
    if (sql.startsWith('SELECT test_results FROM test_executions')) {
      return makeResult([] as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, test_case_id, category, title, file_path, target_symbol FROM repository_saved_tests')) {
      return makeResult(savedTests as unknown as T[]);
    }
    if (sql.startsWith('SELECT generated_tests FROM test_generations')) {
      return makeResult([] as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO regression_selections')) {
      const row = {
        id: `88888888-8888-4888-8888-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        analysis_id: values[2],
        requested_by: values[3],
        mode: values[4],
        base_ref: values[5],
        head_ref: values[6],
        changed_files: JSON.parse(String(values[7])),
        changed_functions: JSON.parse(String(values[8])),
        dependency_map: JSON.parse(String(values[9])),
        selected_tests: JSON.parse(String(values[10])),
        full_suite_tests: JSON.parse(String(values[11])),
        rationale: String(values[12]),
        summary: JSON.parse(String(values[13])),
        prioritization: JSON.parse(String(values[14])),
        created_at: new Date(),
      };
      selections.unshift(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM regression_selections WHERE repository_id')) {
      return makeResult(selections as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM regression_selections WHERE id =')) {
      const found = selections.find((s) => s.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    throw new Error(`Unhandled SQL in regression.spec: ${sql}`);
  };

  return { service: { query } as unknown as DatabaseService };
}

describe('RegressionService (T073)', () => {
  it('runs smart selection against stored commits and knowledge graph, and supports full mode', async () => {
    const db = createFakeRegressionDb();
    const orgs = new OrganizationsService(db.service);
    const service = new RegressionService(db.service, orgs);

    const smart = await service.createSelection(USER_ADMIN_A, REPO_A, {
      mode: 'smart',
      baseRef: 'main',
      headRef: 'develop',
    });
    expect(smart.mode).toBe('smart');
    expect(smart.changedFiles.map((f) => f.path)).toEqual(['src/auth/token.ts']);
    expect(smart.changedFunctions.map((f) => f.name)).toEqual(['verifyToken']);
    expect(smart.selectedTests.map((t) => t.target)).toEqual(['src/auth/auth.controller.spec.ts']);
    expect(smart.summary.fullSuiteCount).toBe(2);
    expect(smart.summary.selectedTestsCount).toBe(1);
    expect(smart.summary.estimatedSavingsPercent).toBe(50);
    expect(smart.rationale).toMatch(/smart mode/i);

    const full = await service.createSelection(USER_ADMIN_A, REPO_A, {
      mode: 'full',
      baseRef: 'main',
      headRef: 'develop',
    });
    expect(full.mode).toBe('full');
    expect(full.selectedTests).toHaveLength(2);
    expect(full.summary.estimatedSavingsPercent).toBe(0);

    const listed = await service.listSelections(USER_ADMIN_A, REPO_A);
    expect(listed.selections).toHaveLength(2);
  });

  it('enforces viewer RBAC (403) and cross-org tenant isolation (404)', async () => {
    const db = createFakeRegressionDb();
    const orgs = new OrganizationsService(db.service);
    const service = new RegressionService(db.service, orgs);

    await expect(
      service.createSelection(USER_VIEWER_A, REPO_A, { mode: 'smart' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.createSelection(USER_ADMIN_B, REPO_A, { mode: 'smart' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(service.listSelections(USER_ADMIN_B, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
