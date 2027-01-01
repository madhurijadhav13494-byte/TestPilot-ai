import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { DashboardService } from './dashboard.service';
import {
  buildExecutionFilterClause,
  normalizeDateBound,
  parseDashboardFilters,
} from './filters';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

describe('Dashboard filters (T079 / Story 8.3)', () => {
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
    expect(built.params[5]).toBe('2026-12-01T00:00:00.000Z');
    expect(built.params[6]).toBe('2026-12-31T23:59:59.999Z');
  });

  it('normalizes date-only bounds and rejects invalid dates and inverted ranges', () => {
    expect(normalizeDateBound('2026-12-15', false)).toBe('2026-12-15T00:00:00.000Z');
    expect(normalizeDateBound('2026-12-15', true)).toBe('2026-12-15T23:59:59.999Z');
    expect(normalizeDateBound('not-a-date', false)).toBeNull();
    expect(() => parseDashboardFilters({ fromDate: 'invalid-date' })).toThrow(
      'Invalid fromDate filter value',
    );
    expect(() => parseDashboardFilters({ toDate: 'invalid-date' })).toThrow(
      'Invalid toDate filter value',
    );
    expect(() =>
      parseDashboardFilters({ fromDate: '2026-12-31', toDate: '2026-12-01' }),
    ).toThrow('Invalid date range: fromDate must be on or before toDate');
  });
});

describe('DashboardService (T077 / Stories 8.1-8.3)', () => {
  it('aggregates all twelve dashboard sections from realistic stored data and enforces tenant isolation', async () => {
    const recordedQueries: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      async query(sql: string, params: unknown[] = []) {
        recordedQueries.push({ sql, params });
        if (sql.includes('FROM repositories')) {
          return makeResult([
            {
              id: REPO_A,
              full_name: 'alpha/api',
              default_branch: 'main',
              selected_branches: ['main', 'develop'],
              sync_status: 'synced',
              last_synced_at: '2026-12-31T09:50:00.000Z',
              created_at: '2026-12-01T10:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM test_executions')) {
          return makeResult([
            {
              id: 'exec-1',
              repository_id: REPO_A,
              branch: 'main',
              commit_sha: 'abc1234',
              framework: 'vitest',
              language: 'TypeScript',
              status: 'completed',
              summary: { durationMs: 1200 },
              test_results: [
                { name: 'adds numbers', file: 'src/math.spec.ts', status: 'passed', durationMs: 400 },
                { name: 'skips legacy', file: 'src/old.spec.ts', status: 'skipped', durationMs: 0 },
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
              language: 'Python',
              status: 'failed',
              summary: { durationMs: 2400 },
              test_results: [
                {
                  name: 'test_login',
                  file: 'tests/test_auth.py',
                  status: 'failed',
                  durationMs: 2400,
                  errorMessage: 'assert 401 == 200',
                },
              ],
              started_at: '2026-12-31T10:00:00.000Z',
              finished_at: '2026-12-31T10:00:02.400Z',
              created_at: '2026-12-31T10:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM test_generations')) {
          return makeResult([
            {
              id: 'gen-1',
              repository_id: REPO_A,
              categories: ['unit', 'api'],
              framework: 'vitest',
              language: 'TypeScript',
              status: 'approved',
              validation_status: 'valid',
              generated_tests: [
                {
                  id: 'tc-1',
                  category: 'unit',
                  title: 'validates token expiry',
                  filePath: 'src/auth.spec.ts',
                  framework: 'vitest',
                  language: 'TypeScript',
                  validationStatus: 'valid',
                  reviewStatus: 'approved',
                },
              ],
              created_at: '2026-12-31T09:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM detected_issues')) {
          return makeResult([
            {
              id: 'i1',
              repository_id: REPO_A,
              execution_id: 'exec-2',
              title: 'Auth login failure',
              category: 'runtime',
              kind: 'confirmed_failure',
              severity: 'high',
              status: 'open',
              file_path: 'src/auth.ts',
              created_at: new Date().toISOString(),
            },
            {
              id: 'i2',
              repository_id: REPO_A,
              execution_id: 'exec-1',
              title: 'Unused guard import',
              category: 'static',
              kind: 'ai_potential',
              severity: 'medium',
              status: 'resolved',
              file_path: 'src/guard.ts',
              created_at: new Date().toISOString(),
            },
          ]);
        }
        if (sql.includes('FROM regression_selections')) {
          return makeResult([
            {
              id: 'reg-1',
              repository_id: REPO_A,
              mode: 'smart',
              base_ref: 'main',
              head_ref: 'develop',
              selected_tests: [{ id: 't1' }, { id: 't2' }],
              full_suite_tests: [{ id: 't1' }, { id: 't2' }, { id: 't3' }, { id: 't4' }],
              rationale: 'Selected impacted auth tests',
              created_at: '2026-12-31T09:30:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM coverage_reports')) {
          return makeResult([
            {
              id: 'cov-1',
              repository_id: REPO_A,
              execution_id: 'exec-2',
              adapter: 'coverage-py',
              branch: 'develop',
              commit_sha: 'def5678',
              metrics: { linePercent: 86.5, branchPercent: 78.0, functionPercent: 90.0 },
              created_at: '2026-12-31T10:00:00.000Z',
            },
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
            {
              id: 'perf-1',
              repository_id: REPO_A,
              tool: 'k6',
              scenario_name: 'checkout-load',
              branch: 'develop',
              commit_sha: 'def5678',
              status: 'completed',
              metrics: {
                responseTime: { p95Ms: 145 },
                load: { throughputRps: 42, errorRatePercent: 0.5 },
              },
              comparison: { hasRegression: true },
              created_at: '2026-12-31T10:10:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM security_scans')) {
          return makeResult([
            {
              id: 'scan-1',
              status: 'completed',
              summary: { totalFindings: 3, riskScore: 45, bySeverity: { critical: 1 } },
            },
          ]);
        }
        if (sql.includes('FROM security_findings')) {
          return makeResult([
            {
              id: 'sf-1',
              scan_id: 'scan-1',
              repository_id: REPO_A,
              scanner: 'osv-scanner',
              category: 'dependency_vulnerability',
              severity: 'critical',
              title: 'Prototype pollution in lodash',
              file_path: 'package.json',
              cve_id: 'CVE-2021-23337',
              created_at: '2026-12-31T10:15:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM execution_history')) {
          return makeResult([
            {
              id: 'hist-1',
              execution_id: 'exec-2',
              repository_id: REPO_A,
              event_type: 'failed',
              status: 'failed',
              actor_type: 'worker',
              actor_id: 'worker-1',
              message: 'Execution finished with 1 failed test',
              created_at: '2026-12-31T10:00:02.000Z',
            },
          ]);
        }
        if (sql.includes('FROM repository_events')) {
          return makeResult([
            {
              id: 'ev-1',
              repository_id: REPO_A,
              event_type: 'push',
              action: null,
              branch: 'develop',
              commit_sha: 'def5678',
              author_name: 'Alice',
              pr_number: null,
              commit_message: 'fix login check',
              pr_title: null,
              received_at: '2026-12-31T09:55:00.000Z',
            },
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
    const data = await service.getOrganizationDashboard(USER_A, ORG_A, {
      repositoryId: REPO_A,
      branch: 'develop',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    expect(data.hasData).toBe(true);
    expect(data.repositoryItems.length).toBe(1);
    expect(data.totals.executionsCount).toBe(2);
    expect(data.totals.testsPassed).toBe(1);
    expect(data.totals.testsFailed).toBe(1);
    expect(data.totals.testsSkipped).toBe(1);
    expect(data.generatedTests.totalCount).toBe(1);
    expect(data.generatedTests.approvedCount).toBe(1);
    expect(data.failedTests.length).toBe(1);
    expect(data.failedTests[0].testName).toBe('test_login');
    expect(data.coverage.latestLinePercent).toBe(86.5);
    expect(data.coverage.recentReports.length).toBe(1);
    expect(data.issues.openCount).toBe(1);
    expect(data.issues.resolvedCount).toBe(1);
    expect(data.issues.recentIssues.length).toBe(2);
    expect(data.regression.runsCount).toBe(1);
    expect(data.regression.smartRunsCount).toBe(1);
    expect(data.performance.regressionsDetected).toBe(1);
    expect(data.performance.recentRuns.length).toBe(1);
    expect(data.security.criticalFindingsCount).toBe(1);
    expect(data.security.recentFindings.length).toBe(1);
    expect(data.testHistory.length).toBe(1);
    expect(data.teamActivity.length).toBe(1);
    expect(data.latestPrStatus?.prNumber).toBe(42);
    expect(data.trends.length).toBe(2);
    expect(data.repositoryTrends).toHaveLength(1);
    expect(data.repositoryTrends[0]).toMatchObject({
      repositoryId: REPO_A,
      fullName: 'alpha/api',
      totalRuns: 2,
      passedRuns: 1,
      failedRuns: 1,
      testsPassed: 1,
      testsFailed: 1,
      testsSkipped: 1,
      avgDurationMs: 1800,
      latestCoveragePercent: 86.5,
      openIssuesCount: 1,
      resolvedIssuesCount: 1,
      trendDirection: 'declining',
      latestPrNumber: 42,
      latestPrConclusion: 'failure',
    });
    expect(data.repositoryTrends[0].points).toHaveLength(2);

    // Every section metadata entry reports filled state
    expect(Object.keys(data.sections)).toHaveLength(12);
    for (const meta of Object.values(data.sections)) {
      expect(meta.hasData).toBe(true);
    }

    // Filters propagate into parameterized SQL queries
    const execQuery = recordedQueries.find((q) => q.sql.includes('FROM test_executions'));
    expect(execQuery?.params).toContain('develop');
    expect(execQuery?.params).toContain('2026-12-31T23:59:59.999Z');

    await expect(service.getOrganizationDashboard(USER_B, ORG_A, {})).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.getOrganizationDashboard(USER_A, ORG_A, { fromDate: 'bad-date' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns empty states for all twelve sections when no records match', async () => {
    const fakeDb = {
      async query() {
        return makeResult([]);
      },
    } as unknown as DatabaseService;

    const fakeOrgs = {
      async requireMembershipOrNotFound() {
        return { role: 'admin', organizationId: ORG_A };
      },
    } as unknown as OrganizationsService;

    const service = new DashboardService(fakeDb, fakeOrgs);
    const data = await service.getOrganizationDashboard(USER_A, ORG_A, {
      fromDate: '2099-01-01',
      toDate: '2099-12-31',
    });

    expect(data.hasData).toBe(false);
    expect(data.totals.executionsCount).toBe(0);
    expect(data.failedTests).toEqual([]);
    expect(data.testHistory).toEqual([]);
    expect(data.teamActivity).toEqual([]);
    expect(data.repositoryTrends).toEqual([]);
    for (const meta of Object.values(data.sections)) {
      expect(meta.hasData).toBe(false);
      expect(meta.count).toBe(0);
    }
  });

  it('uses summary test counts when test_results is empty and computes improving repository trend', async () => {
    const fakeDb = {
      async query(sql: string) {
        if (sql.includes('FROM repositories')) {
          return makeResult([
            {
              id: REPO_A,
              full_name: 'alpha/api',
              default_branch: 'main',
              selected_branches: ['main'],
              sync_status: 'synced',
              created_at: '2026-12-01T10:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM test_executions')) {
          return makeResult([
            {
              id: 'exec-old',
              repository_id: REPO_A,
              branch: 'main',
              commit_sha: 'aaa1111',
              framework: 'vitest',
              status: 'failed',
              summary: { passed: 2, failed: 1, skipped: 1, durationMs: 600 },
              test_results: [],
              started_at: '2026-12-29T10:00:00.000Z',
              finished_at: '2026-12-29T10:00:00.600Z',
              created_at: '2026-12-29T10:00:00.000Z',
            },
            {
              id: 'exec-new',
              repository_id: REPO_A,
              branch: 'main',
              commit_sha: 'bbb2222',
              framework: 'vitest',
              status: 'completed',
              summary: { passed: 5, failed: 0, skipped: 2, durationMs: 1000 },
              test_results: [],
              started_at: '2026-12-30T10:00:00.000Z',
              finished_at: '2026-12-30T10:00:01.000Z',
              created_at: '2026-12-30T10:00:00.000Z',
            },
          ]);
        }
        return makeResult([]);
      },
    } as unknown as DatabaseService;

    const fakeOrgs = {
      async requireMembershipOrNotFound() {
        return { role: 'admin', organizationId: ORG_A };
      },
    } as unknown as OrganizationsService;

    const service = new DashboardService(fakeDb, fakeOrgs);
    const data = await service.getOrganizationDashboard(USER_A, ORG_A, {});

    expect(data.totals.testsPassed).toBe(7);
    expect(data.totals.testsFailed).toBe(1);
    expect(data.totals.testsSkipped).toBe(3);
    expect(data.totals.testsTotal).toBe(11);
    expect(data.totals.avgDurationMs).toBe(800);
    expect(data.repositoryTrends).toHaveLength(1);
    expect(data.repositoryTrends[0].trendDirection).toBe('improving');
    expect(data.failedTests).toHaveLength(1);
    expect(data.failedTests[0].errorMessage).toContain('1 test(s) failed');
  });

  it('filters executions, generations, and issues accurately by category, commit, branch, and execution status and returns filterOptions (FR-049)', async () => {
    const recordedQueries: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      async query(sql: string, params: unknown[] = []) {
        recordedQueries.push({ sql, params });
        if (sql.includes('FROM repositories')) {
          return makeResult([
            {
              id: REPO_A,
              full_name: 'alpha/api',
              default_branch: 'main',
              selected_branches: ['main', 'develop'],
              sync_status: 'synced',
              created_at: '2026-12-01T10:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM test_executions')) {
          return makeResult([
            {
              id: 'exec-api',
              repository_id: REPO_A,
              branch: 'develop',
              commit_sha: 'abc1234',
              framework: 'vitest',
              status: 'failed',
              summary: { durationMs: 500 },
              test_results: [
                {
                  name: 'unit helper',
                  file: 'src/util.spec.ts',
                  status: 'passed',
                  category: 'unit',
                  durationMs: 100,
                },
                {
                  name: 'GET /orders returns 200',
                  file: 'src/orders.api.spec.ts',
                  status: 'failed',
                  category: 'api',
                  durationMs: 400,
                  errorMessage: 'Expected 200 got 500',
                },
              ],
              started_at: '2026-12-30T10:00:00.000Z',
              finished_at: '2026-12-30T10:00:00.500Z',
              created_at: '2026-12-30T10:00:00.000Z',
            },
            {
              id: 'exec-unit-only',
              repository_id: REPO_A,
              branch: 'develop',
              commit_sha: 'abc1234',
              framework: 'vitest',
              status: 'failed',
              summary: { durationMs: 300 },
              test_results: [
                {
                  name: 'math fails',
                  file: 'src/math.spec.ts',
                  status: 'failed',
                  category: 'unit',
                  durationMs: 300,
                  errorMessage: 'Assertion failed',
                },
              ],
              started_at: '2026-12-30T11:00:00.000Z',
              finished_at: '2026-12-30T11:00:00.300Z',
              created_at: '2026-12-30T11:00:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM test_generations')) {
          return makeResult([
            {
              id: 'gen-unit',
              repository_id: REPO_A,
              categories: ['unit'],
              framework: 'vitest',
              language: 'TypeScript',
              status: 'approved',
              validation_status: 'valid',
              generated_tests: [
                { id: 'tc-u', category: 'unit', title: 'unit test', reviewStatus: 'approved' },
              ],
              created_at: '2026-12-30T09:00:00.000Z',
            },
            {
              id: 'gen-api',
              repository_id: REPO_A,
              categories: ['api'],
              framework: 'vitest',
              language: 'TypeScript',
              status: 'approved',
              validation_status: 'valid',
              generated_tests: [
                { id: 'tc-a', category: 'api', title: 'api contract test', reviewStatus: 'approved' },
              ],
              created_at: '2026-12-30T09:30:00.000Z',
            },
          ]);
        }
        if (sql.includes('FROM detected_issues')) {
          return makeResult([
            {
              id: 'issue-api',
              repository_id: REPO_A,
              execution_id: 'exec-api',
              title: 'Orders endpoint 500',
              category: 'api',
              kind: 'confirmed_failure',
              severity: 'high',
              status: 'open',
              file_path: 'src/orders.ts',
              created_at: '2026-12-30T10:01:00.000Z',
            },
          ]);
        }
        return makeResult([]);
      },
    } as unknown as DatabaseService;

    const fakeOrgs = {
      async requireMembershipOrNotFound() {
        return { role: 'admin', organizationId: ORG_A };
      },
    } as unknown as OrganizationsService;

    const service = new DashboardService(fakeDb, fakeOrgs);
    const data = await service.getOrganizationDashboard(USER_A, ORG_A, {
      repositoryId: REPO_A,
      branch: 'develop',
      commit: 'abc1234',
      category: 'API',
      status: 'failed',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    // Only the matching API test result and execution should be counted
    expect(data.totals.executionsCount).toBe(1);
    expect(data.totals.testsTotal).toBe(1);
    expect(data.totals.testsFailed).toBe(1);
    expect(data.totals.testsPassed).toBe(0);
    expect(data.failedTests).toHaveLength(1);
    expect(data.failedTests[0].testName).toBe('GET /orders returns 200');
    expect(data.generatedTests.runsCount).toBe(1);
    expect(data.generatedTests.totalCount).toBe(1);
    expect(data.generatedTests.items[0].category).toBe('api');

    // detected_issues should be scoped by execution_id (not status = 'failed') and LOWER(category)
    const issuesQuery = recordedQueries.find((q) => q.sql.includes('FROM detected_issues'));
    expect(issuesQuery?.sql).toContain('LOWER(category) = LOWER(');
    expect(issuesQuery?.sql).toContain('execution_id = ANY(');
    expect(issuesQuery?.sql).not.toContain('status = $');
    expect(issuesQuery?.params).toContainEqual(['exec-api']);

    // filterOptions aggregates unique sorted values from loaded org records
    expect(data.filterOptions.branches).toEqual(['develop', 'main']);
    expect(data.filterOptions.commits).toEqual(['abc1234']);
    expect(data.filterOptions.categories).toEqual(['api', 'unit']);
    expect(data.filterOptions.statuses).toContain('failed');
    expect(data.filterOptions.statuses).toContain('open');
  });
});
