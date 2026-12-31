import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService, ReleasableClient } from '../common/database';
import type { WorkerOrchestratorService } from '../execution/orchestrator';
import { OrganizationsService } from '../organizations';
import { AnalysisService, runStaticAnalysis } from './analysis.service';
import { analyzeComplexity } from './complexity';
import { detectLanguagesAndFrameworks } from './detect';
import { KnowledgeGraphService } from './graph';
import { parseRepositoryFiles } from './parsers';
import { identifyEndpointsAndModels } from './symbols';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

const SAMPLE_FILES = [
  {
    path: 'src/users/users.controller.ts',
    content: `
import { Controller, Get, Post } from '@nestjs/common';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  @Get()
  listUsers() {
    return [];
  }

  @Post()
  createUser() {
    return {};
  }
}
`,
  },
  {
    path: 'src/users/users.service.ts',
    content: `
import { describe } from 'vitest';

export function validateEmail(email: string): boolean {
  if (!email) {
    return false;
  }
  return email.includes('@') && email.includes('.');
}

export class UsersService {
  findAll() {
    return [];
  }
}
`,
  },
  {
    path: 'db/migrations/0001_users.sql',
    content: `
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL
);
`,
  },
];

function createFakeAnalysisDb() {
  let seq = 1;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [
    { id: REPO_A, organization_id: ORG_A, full_name: 'org-alpha/web-app', default_branch: 'main' },
  ];
  const analyses: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  const edges: Array<Record<string, unknown>> = [];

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

    if (sql.startsWith('SELECT id, organization_id FROM repositories WHERE id = $1')) {
      const found = repos.find((r) => r.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT changed_files FROM repository_events')) {
      return makeResult([{ changed_files: ['src/index.ts'] }] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO repository_analyses')) {
      const row = {
        id: `66666666-6666-4666-8666-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        requested_by: values[2],
        worker_job_id: values[3],
        branch: values[4],
        commit_sha: values[5],
        status: 'completed',
        languages: JSON.parse(String(values[6])),
        frameworks: JSON.parse(String(values[7])),
        functions: JSON.parse(String(values[8])),
        classes: JSON.parse(String(values[9])),
        imports: JSON.parse(String(values[10])),
        dependencies: JSON.parse(String(values[11])),
        endpoints: JSON.parse(String(values[12])),
        models: JSON.parse(String(values[13])),
        complexity: JSON.parse(String(values[14])),
        conventions: JSON.parse(String(values[15])),
        summary: JSON.parse(String(values[16])),
        error: null,
        started_at: new Date(),
        completed_at: new Date(),
        created_at: new Date(),
      };
      analyses.unshift(row);
      return makeResult([row] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE repository_analyses SET summary = $2::jsonb')) {
      const found = analyses.find((a) => a.id === values[0]);
      if (found) found.summary = JSON.parse(String(values[1]));
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT id FROM repository_analyses')) {
      const found = analyses.filter((a) => a.repository_id === values[0] && a.organization_id === values[1]);
      return makeResult(found.slice(0, 1).map((a) => ({ id: a.id })) as unknown as T[]);
    }

    if (sql.startsWith('SELECT * FROM repository_analyses')) {
      if (sql.includes('WHERE id = $1')) {
        const found = analyses.find(
          (a) => a.id === values[0] && a.repository_id === values[1] && a.organization_id === values[2],
        );
        return makeResult((found ? [found] : []) as unknown as T[]);
      }
      return makeResult(
        analyses.filter((a) => a.repository_id === values[0] && a.organization_id === values[1]) as unknown as T[],
      );
    }

    if (sql.startsWith('INSERT INTO code_nodes')) {
      const id = `77777777-7777-4777-8777-${String(++seq).padStart(12, '0')}`;
      nodes.push({
        id,
        organization_id: values[0],
        repository_id: values[1],
        analysis_id: values[2],
        node_type: values[3],
        name: values[4],
        qualified_name: values[5],
        file_path: values[6],
        line_start: values[7],
        line_end: values[8],
        language: values[9],
        metadata: JSON.parse(String(values[10])),
      });
      return makeResult([{ id }] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO code_edges')) {
      edges.push({
        id: `88888888-8888-4888-8888-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        analysis_id: values[2],
        source_node_id: values[3],
        target_node_id: values[4],
        edge_type: values[5],
        metadata: JSON.parse(String(values[6])),
      });
      return makeResult([]);
    }

    if (sql.startsWith('SELECT id, organization_id, repository_id, analysis_id, node_type')) {
      let filtered = nodes.filter(
        (n) => n.repository_id === values[0] && n.organization_id === values[1],
      );
      if (sql.includes('LOWER(name) LIKE')) {
        const needle = String(values.find((v) => typeof v === 'string' && v.startsWith('%')) ?? '')
          .replace(/%/g, '');
        filtered = filtered.filter(
          (n) =>
            String(n.name).toLowerCase().includes(needle) ||
            String(n.qualified_name).toLowerCase().includes(needle) ||
            String(n.file_path).toLowerCase().includes(needle),
        );
      }
      if (sql.includes('node_type = $')) {
        const typeVal = values.find((v) =>
          ['file', 'module', 'function', 'class', 'endpoint', 'model'].includes(String(v)),
        );
        if (typeVal) filtered = filtered.filter((n) => n.node_type === typeVal);
      }
      return makeResult(filtered as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, repository_id, analysis_id, source_node_id')) {
      const ids = new Set((values[2] as string[]) ?? []);
      const filtered = edges.filter(
        (e) =>
          e.repository_id === values[0] &&
          e.organization_id === values[1] &&
          (ids.has(String(e.source_node_id)) || ids.has(String(e.target_node_id))),
      );
      return makeResult(filtered as unknown as T[]);
    }

    throw new Error(`Unhandled SQL in analysis.spec: ${sql}`);
  };

  const client: ReleasableClient = { query, release: () => undefined };
  const service = {
    query,
    withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
  } as unknown as DatabaseService;

  return { service, analyses, nodes, edges };
}

describe('Code analysis & knowledge graph (T037-T044)', () => {
  it('detects languages, frameworks, AST symbols, endpoints, models, and complexity', () => {
    const detection = detectLanguagesAndFrameworks(SAMPLE_FILES);
    expect(detection.languages.map((l) => l.name)).toContain('TypeScript');
    expect(detection.languages.map((l) => l.name)).toContain('SQL');
    expect(detection.frameworks.map((f) => f.name)).toContain('NestJS');
    expect(detection.frameworks.map((f) => f.name)).toContain('Vitest');

    const ast = parseRepositoryFiles(SAMPLE_FILES);
    expect(ast.functions.map((f) => f.name)).toContain('validateEmail');
    expect(ast.classes.map((c) => c.name)).toContain('UsersController');
    expect(ast.classes.map((c) => c.name)).toContain('UsersService');
    expect(ast.dependencies.some((d) => d.isInternal && d.toModule === './users.service')).toBe(true);

    const symbols = identifyEndpointsAndModels(SAMPLE_FILES);
    expect(symbols.endpoints.map((e) => `${e.method} ${e.path}`)).toEqual([
      'GET /users',
      'POST /users',
    ]);
    expect(symbols.models[0]).toMatchObject({ name: 'users', kind: 'sql_table' });

    const complexity = analyzeComplexity(SAMPLE_FILES, ast.functions);
    expect(complexity.totalFiles).toBe(3);
    expect(complexity.maxCyclomaticComplexity).toBeGreaterThanOrEqual(2);

    const combined = runStaticAnalysis(SAMPLE_FILES);
    expect(combined.endpoints).toHaveLength(2);
  });

  it('persists analysis, enqueues worker job, indexes graph nodes/edges, and enforces tenant isolation', async () => {
    const db = createFakeAnalysisDb();
    const orgs = new OrganizationsService(db.service);
    const graph = new KnowledgeGraphService(db.service, orgs);
    const orchestrator = {
      enqueueJob: vi.fn().mockResolvedValue({ jobId: '99999999-9999-4999-8999-999999999901' }),
    } as unknown as WorkerOrchestratorService;
    const analysisService = new AnalysisService(db.service, orgs, orchestrator, graph);

    // Viewer forbidden
    await expect(
      analysisService.runAnalysis(USER_VIEWER_A, REPO_A, { branch: 'main', files: SAMPLE_FILES }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Admin runs analysis
    const res = await analysisService.runAnalysis(USER_ADMIN_A, REPO_A, {
      branch: 'main',
      files: SAMPLE_FILES,
    });
    expect(res.status).toBe('completed');
    expect(res.workerJobId).toBe('99999999-9999-4999-8999-999999999901');
    expect(res.summary.endpointsCount).toBe(2);
    expect(res.summary.modelsCount).toBe(1);
    expect(res.summary.nodesCount).toBeGreaterThan(5);
    expect(res.summary.edgesCount).toBeGreaterThan(4);

    // Graph search returns matching endpoint nodes + connected edges
    const search = await graph.searchGraph(USER_ADMIN_A, REPO_A, {
      q: 'users',
      nodeType: 'endpoint',
    });
    expect(search.totalNodes).toBe(2);
    expect(search.edges.length).toBeGreaterThanOrEqual(2);

    // Cross-org access rejected with 404
    await expect(analysisService.listAnalyses(USER_ADMIN_B, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(graph.searchGraph(USER_ADMIN_B, REPO_A, { q: 'users' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
