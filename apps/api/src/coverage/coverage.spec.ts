import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { computeCoverageMetrics } from './coverage-computation';
import { CoverageService } from './coverage.service';
import { buildQualityScorecard, compareCoverageReports } from './trends';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const EXEC_1 = '77777777-7777-4777-8777-777777777701';
const EXEC_2 = '77777777-7777-4777-8777-777777777702';
const USER_ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_OUTSIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeCoverageDb() {
  let seq = 0;
  const members = [
    { organization_id: ORG_A, user_id: USER_ADMIN, role: 'admin' },
    { organization_id: ORG_A, user_id: USER_VIEWER, role: 'viewer' },
  ];
  const repos = [{ id: REPO_A, organization_id: ORG_A }];
  const executions = [
    {
      id: EXEC_1,
      organization_id: ORG_A,
      repository_id: REPO_A,
      branch: 'main',
      commit_sha: 'abc1111',
      framework: 'vitest',
      status: 'completed',
      summary: { total: 10, passed: 9, failed: 1, skipped: 0, durationMs: 420 },
    },
    {
      id: EXEC_2,
      organization_id: ORG_A,
      repository_id: REPO_A,
      branch: 'main',
      commit_sha: 'def2222',
      framework: 'vitest',
      status: 'completed',
      summary: { total: 12, passed: 12, failed: 0, skipped: 0, durationMs: 450 },
    },
  ];
  const reports: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((r) => r.organization_id === values[0] && r.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id, repository_id, branch, commit_sha')) {
      const e = executions.find((x) => x.id === values[0]);
      return makeResult((e ? [e] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT id, organization_id FROM repositories')) {
      const r = repos.find((x) => x.id === values[0]);
      return makeResult((r ? [r] : []) as unknown as T[]);
    }
    if (sql.startsWith('SELECT COUNT(*) FILTER')) {
      return makeResult([{ confirmed_count: 1, high_severity_count: 1 }] as unknown as T[]);
    }
    if (sql.startsWith('SELECT summary FROM e2e_test_runs')) {
      return makeResult([{ summary: { passRatePercent: 95 } }] as unknown as T[]);
    }
    if (sql.startsWith('SELECT * FROM coverage_reports')) {
      const matched = reports
        .filter((r) => r.repository_id === values[0] && r.organization_id === values[1])
        .reverse();
      return makeResult(matched as unknown as T[]);
    }
    if (sql.startsWith('INSERT INTO coverage_reports')) {
      seq += 1;
      const now = new Date(Date.now() + seq * 1000).toISOString();
      const row: Record<string, unknown> = {
        id: `cov-report-${seq}`,
        organization_id: values[0],
        repository_id: values[1],
        execution_id: values[2],
        created_by: values[3],
        adapter: values[4],
        commit_sha: values[5],
        branch: values[6],
        metrics: JSON.parse(String(values[7])),
        modules: JSON.parse(String(values[8])),
        uncovered_code: JSON.parse(String(values[9])),
        comparison: values[10] ? JSON.parse(String(values[10])) : null,
        scorecard: JSON.parse(String(values[11])),
        created_at: now,
        updated_at: now,
      };
      reports.push(row);
      return makeResult([row] as unknown as T[]);
    }
    return makeResult([] as unknown as T[]);
  };

  return { query };
}

describe('Coverage module (T100-T102)', () => {
  it('computes line, branch, function, and module coverage with uncovered ranges', () => {
    const computed = computeCoverageMetrics([
      {
        filePath: 'src/billing/invoice.ts',
        linesTotal: 10,
        linesCovered: 7,
        uncoveredLines: [4, 5, 9],
        branchesTotal: 4,
        branchesCovered: 2,
        uncoveredBranches: [5],
        functionsTotal: 2,
        functionsCovered: 1,
        uncoveredFunctions: ['voidInvoice'],
      },
    ]);

    expect(computed.metrics.line.percent).toBe(70);
    expect(computed.metrics.branch.percent).toBe(50);
    expect(computed.metrics.function.percent).toBe(50);
    expect(computed.modules).toHaveLength(1);
    expect(computed.uncoveredCode[0].uncoveredLineRanges).toEqual(['4-5', '9']);
  });

  it('builds commit-to-commit deltas and a multi-signal quality scorecard', () => {
    const prev = computeCoverageMetrics([
      {
        filePath: 'src/auth/login.ts',
        linesTotal: 10,
        linesCovered: 6,
        uncoveredLines: [1, 2, 3, 4],
        branchesTotal: 4,
        branchesCovered: 2,
        uncoveredBranches: [2],
        functionsTotal: 2,
        functionsCovered: 1,
        uncoveredFunctions: ['reset'],
      },
    ]);
    const curr = computeCoverageMetrics([
      {
        filePath: 'src/auth/login.ts',
        linesTotal: 10,
        linesCovered: 9,
        uncoveredLines: [4],
        branchesTotal: 4,
        branchesCovered: 4,
        uncoveredBranches: [],
        functionsTotal: 2,
        functionsCovered: 2,
        uncoveredFunctions: [],
      },
    ]);

    const delta = compareCoverageReports(
      { commitSha: 'def222', metrics: curr.metrics, modules: curr.modules },
      {
        id: 'prev-1',
        commitSha: 'abc111',
        createdAt: '2026-01-01T00:00:00.000Z',
        metrics: prev.metrics,
        modules: prev.modules,
      },
    );
    expect(delta?.direction).toBe('improved');
    expect(delta?.lineDeltaPercent).toBe(30);

    const scorecard = buildQualityScorecard({
      metrics: curr.metrics,
      testPassRatePercent: 80,
      openConfirmedFailures: 2,
      openHighSeverityIssues: 1,
      e2ePassRatePercent: 85,
    });
    expect(scorecard.coverageIsSoleMeasure).toBe(false);
    expect(scorecard.signals.length).toBeGreaterThanOrEqual(5);
    expect(scorecard.disclaimer).toContain('never used as the sole measure');
  });

  it('persists coverage reports, tracks trends, and enforces RBAC', async () => {
    const fakeDb = createFakeCoverageDb();
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const service = new CoverageService(fakeDb as unknown as DatabaseService, orgs);

    await expect(
      service.ingestCoverage(USER_VIEWER, EXEC_1, {
        format: 'coverage-py',
        payload: JSON.stringify({
          files: { 'a.py': { executed_lines: [1], missing_lines: [2] } },
        }),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const first = await service.ingestCoverage(USER_ADMIN, EXEC_1, {
      format: 'coverage-py',
      payload: JSON.stringify({
        files: {
          'src/billing/calc.py': { executed_lines: [1, 2, 3], missing_lines: [4, 5] },
        },
      }),
    });
    expect(first.metrics.line.percent).toBe(60);
    expect(first.scorecard.coverageIsSoleMeasure).toBe(false);

    const second = await service.ingestCoverage(USER_ADMIN, EXEC_2, {
      format: 'go-coverage',
      payload: `mode: set\nsrc/billing/calc.go:1.1,5.1 5 1\n`,
    });
    expect(second.comparison?.direction).toBe('improved');

    const repoCov = await service.getRepositoryCoverage(USER_ADMIN, REPO_A);
    expect(repoCov.reports).toHaveLength(2);
    expect(repoCov.trends).toHaveLength(2);
    expect(repoCov.latest?.id).toBe(second.id);

    await expect(service.getRepositoryCoverage(USER_OUTSIDER, REPO_A)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects malformed coverage payloads with BadRequestException instead of throwing raw syntax errors', async () => {
    const fakeDb = createFakeCoverageDb();
    const orgs = new OrganizationsService(fakeDb as unknown as DatabaseService);
    const service = new CoverageService(fakeDb as unknown as DatabaseService, orgs);

    await expect(
      service.ingestCoverage(USER_ADMIN, EXEC_1, {
        format: 'coverage-py',
        payload: '{not valid json',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
