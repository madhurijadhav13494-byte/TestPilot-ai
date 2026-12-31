import { NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { DashboardService } from './dashboard.service';
import { buildExecutionFilterClause, parseDashboardFilters } from './filters';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

describe('Dashboard filters (T079)', () => {
  it('parses valid filter params and builds parameterized SQL clauses', () => {
    const filters = parseDashboardFilters({
      repositoryId: REPO_A,
      branch: 'main',
      commit: 'abc1234',
      category: 'security',
      status: 'failed',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    const built = buildExecutionFilterClause(ORG_A, filters);
    expect(built.whereSql).toContain('organization_id = $1');
    expect(built.whereSql).toContain('repository_id = $2');
    expect(built.whereSql).toContain('branch = $3');
    expect(built.whereSql).toContain('commit_sha = $4');
    expect(built.whereSql).toContain('status = $5');
    expect(built.params.length).toBe(7);
  });
});

describe('DashboardService (T077)', () => {
  it('aggregates realistic stored data across executions, issues, coverage, PR checks, perf, and security', async () => {
    const fakeDb = {
      async query(sql: string) {
        if (sql.includes('FROM repositories')) {
          return makeResult([{ id: REPO_A, full_name: 'alpha/api' }]);
        }
        if (sql.includes('FROM test_executions')) {
          return makeResult([
            {
              id: 'exec-1',
              repository_id: REPO_A,
              branch: 'main',
              commit_sha: 'abc1234',
              framework: 'vitest',
              status: 'completed',
              summary: { durationMs: 1200 },
              test_results: [
                { status: 'passed', durationMs: 400 },
                { status: 'passed', durationMs: 800 },
              ],
              started_at: '2026-12-30T10:00:00.000Z',
              finished_at: '2026-12-30T10:00:01.200Z',
              created_at: '2026-12-30T10:00:00.000Z',
            },
            {
              id: 'exec-2',
              repository_id: REPO_A,
              branch: 'develop',
              commit_sha: 'def5678',
              framework: 'pytest',
              status: 'failed',
              summary: { durationMs: 2400 },
              test_results: [{ status: 'failed', durationMs: 2400 }],
              started_at: '2026-12-31T10:00:00.000Z',
              finished_at: '2026-12-31T10:00:02.400Z',
              created_at: '2026-12-31T10:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM detected_issues')) {
          return makeResult([
            { id: 'i1', category: 'runtime', kind: 'confirmed_failure', severity: 'high', status: 'open', created_at: new Date().toISOString() },
            { id: 'i2', category: 'static', kind: 'ai_potential', severity: 'medium', status: 'resolved', created_at: new Date().toISOString() },
          ]);
        }
        if (sql.includes('FROM coverage_reports')) {
          return makeResult([
            { metrics: { linePercent: 86.5, branchPercent: 78.0, functionPercent: 90.0 }, created_at: '2026-12-31T10:00:00.000Z' },
          ]);
        }
        if (sql.includes('FROM pr_check_runs')) {
          return makeResult([
            {
              id: 'pr-1',
              repository_id: REPO_A,
              pr_number: 42,
              branch: 'develop',
              head_sha: 'def5678',
              check_name: 'TesyPilot AI Tests',
              conclusion: 'failure',
              tests_passed: 2,
              tests_failed: 1,
              tests_skipped: 0,
              coverage_percent: '86.50',
              completed_at: '2026-12-31T10:05:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM performance_test_runs')) {
          return makeResult([
            { metrics: { responseTime: { p95Ms: 145 }, load: { throughputRps: 42 } }, comparison: { hasRegression: true } },
          ]);
        }
        if (sql.includes('FROM security_scans')) {
          return makeResult([
            { status: 'completed', summary: { totalFindings: 3, riskScore: 45, bySeverity: { critical: 1 } } },
          ]);
        }
        return makeResult([]);
      },
    } as unknown as DatabaseService;

    const fakeOrgs = {
      async requireMembershipOrNotFound(userId: string) {
        if (userId === USER_B) throw new NotFoundException('Organization not found');
        return { role: 'admin', organizationId: ORG_A };
      },
    } as unknown as OrganizationsService;

    const service = new DashboardService(fakeDb, fakeOrgs);
    const data = await service.getOrganizationDashboard(USER_A, ORG_A, { branch: 'develop' });

    expect(data.hasData).toBe(true);
    expect(data.totals.executionsCount).toBe(2);
    expect(data.totals.testsPassed).toBe(2);
    expect(data.totals.testsFailed).toBe(1);
    expect(data.coverage.latestLinePercent).toBe(86.5);
    expect(data.issues.openCount).toBe(1);
    expect(data.issues.resolvedCount).toBe(1);
    expect(data.performance.regressionsDetected).toBe(1);
    expect(data.security.criticalFindingsCount).toBe(1);
    expect(data.latestPrStatus?.prNumber).toBe(42);
    expect(data.trends.length).toBe(2);

    await expect(service.getOrganizationDashboard(USER_B, ORG_A, {})).rejects.toThrow(
      NotFoundException,
    );
  });
});
