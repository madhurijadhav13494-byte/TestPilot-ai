import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { classifyIssueFinding } from './classification';
import { detectDependencyVulnerabilities } from './dependencies';
import { IssuesService } from './issues.service';
import { buildIssueDrafts } from './reports';
import { analyzeRuntimeFailures, extractLocationFromStackTrace } from './runtime';
import { detectStaticIssues } from './static';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const EXEC_A = '77777777-7777-4777-8777-777777777701';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeIssuesDb() {
  let seq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A }];
  const executions = [
    {
      id: EXEC_A,
      organization_id: ORG_A,
      repository_id: REPO_A,
      framework: 'pytest',
      status: 'failed',
      error: 'Test suite failed with AssertionError',
      logs: ['pytest started', '1 failed, 0 passed', 'MemoryError warning threshold approached'],
      test_results: [
        {
          name: 'test_checkout_total',
          file: 'tests/test_checkout.py',
          status: 'failed',
          durationMs: 42,
          errorMessage: 'AssertionError: expected 100 got 95',
          stackTrace: 'File "tests/test_checkout.py", line 18\nAssertionError: expected 100 got 95',
        },
      ],
      stack_traces: [
        {
          testName: 'test_checkout_total',
          message: 'AssertionError: expected 100 got 95',
          file: 'tests/test_checkout.py',
          line: 18,
          column: null,
          raw: 'File "tests/test_checkout.py", line 18\nAssertionError: expected 100 got 95',
        },
      ],
    },
  ];
  const issues: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id FROM repositories')) {
      const r = repos.find((x) => x.id === values[0]);
      return makeResult((r ? [r] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id FROM test_executions')) {
      const e = executions.find((x) => x.id === values[0]);
      return makeResult((e ? [{ id: e.id, organization_id: e.organization_id }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, repository_id, framework')) {
      const e = executions.find((x) => x.id === values[0]);
      return makeResult((e ? [e] : []) as unknown as T[]);
    }
    if (sql.startsWith('DELETE FROM detected_issues')) {
      const keep = issues.filter((i) => !(i.execution_id === values[0] && i.organization_id === values[1]));
      issues.length = 0;
      issues.push(...keep);
      return makeResult([] as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO detected_issues')) {
      const row: Record<string, unknown> = {
        id: `88888888-8888-4888-8888-${String(++seq).padStart(12, '0')}`,
        organization_id: values[0],
        repository_id: values[1],
        execution_id: values[2],
        title: values[3],
        description: values[4],
        source: values[5],
        category: values[6],
        kind: values[7],
        severity: values[8],
        file_path: values[9],
        line_start: values[10],
        line_end: values[11],
        reproduction: values[12],
        evidence: JSON.parse(String(values[13])),
        remediation: values[14],
        confidence: values[15],
        status: values[16],
        classification_rationale: values[17],
        metadata: JSON.parse(String(values[18])),
        created_by: values[19],
        created_at: new Date(),
        updated_at: new Date(),
      };
      issues.push(row);
      return makeResult([row] as unknown as T[]);
    }
    if (sql.startsWith('SELECT di.* FROM detected_issues di')) {
      const userId = values[0];
      const userOrgIds = new Set(
        members.filter((m) => m.user_id === userId).map((m) => m.organization_id),
      );
      let filtered = issues.filter((i) => userOrgIds.has(String(i.organization_id)));
      if (sql.includes('di.severity =')) {
        const sev = values.find((v) => ['critical', 'high', 'medium', 'low', 'info'].includes(String(v)));
        if (sev) filtered = filtered.filter((i) => i.severity === sev);
      }
      if (sql.includes('di.kind =')) {
        const kind = values.find((v) => v === 'confirmed_failure' || v === 'ai_potential');
        if (kind) filtered = filtered.filter((i) => i.kind === kind);
      }
      if (sql.includes('LOWER(di.file_path) LIKE')) {
        const pat = values.find((v) => typeof v === 'string' && v.startsWith('%') && v.endsWith('%')) as string | undefined;
        if (pat) {
          const needle = pat.slice(1, -1).toLowerCase();
          filtered = filtered.filter((i) => String(i.file_path).toLowerCase().includes(needle));
        }
      }
      return makeResult(filtered as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM detected_issues WHERE id =')) {
      const found = issues.find((i) => i.id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    if (sql.startsWith('UPDATE detected_issues SET status =')) {
      const found = issues.find((i) => i.id === values[0]);
      if (found) found.status = values[1];
      return makeResult((found ? [found] : []) as unknown as T[]);
    }
    throw new Error(`Unhandled SQL in issues.spec: ${sql}`);
  };

  return { service: { query } as unknown as DatabaseService, issues };
}

describe('Issues & failure analysis (T064-T069)', () => {
  it('T064: detects null/undefined, input handling, and logic inconsistency static issues', () => {
    const findings = detectStaticIssues([
      {
        path: 'src/cart.ts',
        content: [
          'const name = user!.profile.name;',
          'if (a = b) { return; }',
          'try { JSON.parse(x).id; } catch (e) {}',
          'if (x === x) { eval(x); }',
        ].join('\n'),
      },
    ]);
    const categories = new Set(findings.map((f) => f.category));
    expect(categories.has('null-undefined')).toBe(true);
    expect(categories.has('input-handling')).toBe(true);
    expect(categories.has('logic-inconsistency')).toBe(true);
  });

  it('T065: analyzes runtime failures, stack traces, and memory/timeout signals', () => {
    expect(extractLocationFromStackTrace('  at run (src/app.ts:42:5)')).toEqual({
      file: 'src/app.ts',
      line: 42,
    });
    const findings = analyzeRuntimeFailures({
      executionId: EXEC_A,
      framework: 'vitest',
      status: 'failed',
      logs: ['FATAL ERROR: JavaScript heap out of memory'],
      testResults: [
        {
          name: 'slow test',
          file: 'src/slow.spec.ts',
          status: 'passed',
          durationMs: 7500,
          errorMessage: null,
          stackTrace: null,
        },
        {
          name: 'null deref',
          file: null,
          status: 'failed',
          durationMs: 10,
          errorMessage: 'TypeError: cannot read properties of undefined',
          stackTrace: 'at checkout (src/checkout.ts:27:10)',
        },
      ],
      stackTraces: [],
    });
    expect(findings.some((f) => f.category === 'memory')).toBe(true);
    expect(findings.some((f) => f.category === 'performance')).toBe(true);
    expect(findings.some((f) => f.filePath === 'src/checkout.ts' && f.lineStart === 27)).toBe(true);
  });

  it('T066: detects known dependency vulnerabilities and unpinned specs', () => {
    const findings = detectDependencyVulnerabilities([
      { name: 'lodash', version: '4.17.15', ecosystem: 'npm' },
      { name: 'express', version: '4.21.0', ecosystem: 'npm' },
      { name: 'some-lib', version: 'latest', ecosystem: 'npm' },
    ]);
    expect(findings.some((f) => f.hasKnownVulnerability && f.title.includes('CVE-2021-23337'))).toBe(true);
    expect(findings.some((f) => f.title.includes('express'))).toBe(false);
    expect(findings.some((f) => f.category === 'dependency-risk')).toBe(true);
  });

  it('T068 & T069: distinguishes confirmed_failure vs ai_potential and builds sorted complete reports', () => {
    const runtime = analyzeRuntimeFailures({
      executionId: EXEC_A,
      framework: 'pytest',
      status: 'failed',
      logs: [],
      testResults: [
        {
          name: 't1',
          file: 'a.py',
          status: 'failed',
          durationMs: 10,
          errorMessage: 'AssertionError: nope',
          stackTrace: null,
        },
      ],
      stackTraces: [],
    });
    const stat = detectStaticIssues([{ path: 'b.ts', content: 'if (true) { x(); }' }]);
    expect(classifyIssueFinding(runtime[0]).kind).toBe('confirmed_failure');
    expect(classifyIssueFinding(stat[0]).kind).toBe('ai_potential');

    const drafts = buildIssueDrafts([...stat, ...runtime]);
    expect(drafts[0].kind).toBe('confirmed_failure');
    expect(drafts[0].remediation.length).toBeGreaterThan(0);
    expect(drafts[0].reproduction.length).toBeGreaterThan(0);
    expect(drafts[0].confidence).toBeGreaterThanOrEqual(0.85);
  });

  it('T067: runs failure-analysis API on realistic stored execution data, filters, enforces RBAC and isolation', async () => {
    const db = createFakeIssuesDb();
    const orgs = new OrganizationsService(db.service);
    const service = new IssuesService(db.service, orgs);

    // Viewer cannot run failure analysis
    await expect(service.runFailureAnalysis(USER_VIEWER_A, EXEC_A, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    // Cross-org outsider gets 404
    await expect(service.runFailureAnalysis(USER_ADMIN_B, EXEC_A, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );

    const analysis = await service.runFailureAnalysis(USER_ADMIN_A, EXEC_A, {
      sourceFiles: [{ path: 'src/checkout.ts', content: 'const x = user!.cart.total;' }],
      dependencies: [{ name: 'lodash', version: '4.17.15', filePath: 'package.json' }],
    });

    expect(analysis.executionId).toBe(EXEC_A);
    expect(analysis.summary.confirmedFailures).toBeGreaterThanOrEqual(2);
    expect(analysis.summary.aiPotentialIssues).toBeGreaterThanOrEqual(1);

    const confirmedOnly = await service.listIssues(USER_ADMIN_A, { kind: 'confirmed_failure' });
    expect(confirmedOnly.issues.every((i) => i.kind === 'confirmed_failure')).toBe(true);

    const fileFiltered = await service.listIssues(USER_ADMIN_A, { file: 'checkout.ts' });
    expect(fileFiltered.issues.length).toBe(1);
    expect(fileFiltered.issues[0].filePath).toBe('src/checkout.ts');

    const issueId = analysis.issues[0].id;
    const updated = await service.updateIssueStatus(USER_ADMIN_A, issueId, {
      status: 'acknowledged',
    });
    expect(updated.status).toBe('acknowledged');

    // Cross-org cannot fetch issue detail
    await expect(service.getIssue(USER_ADMIN_B, issueId)).rejects.toBeInstanceOf(NotFoundException);
  });
});
