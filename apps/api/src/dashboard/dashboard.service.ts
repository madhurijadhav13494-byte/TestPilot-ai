import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import type {
  DashboardAggregateResponse,
  DashboardCoverageReportItem,
  DashboardFailedTestItem,
  DashboardFilterOptions,
  DashboardGeneratedTestItem,
  DashboardIssueItem,
  DashboardModuleBreakdown,
  DashboardPerformanceRunItem,
  DashboardPrStatusItem,
  DashboardRecentRunItem,
  DashboardRegressionItem,
  DashboardRepositoryItem,
  DashboardRepositoryTrendItem,
  DashboardSectionKey,
  DashboardSectionMeta,
  DashboardSecurityFindingItem,
  DashboardTeamActivityItem,
  DashboardTestHistoryItem,
  DashboardTrendDirection,
  DashboardTrendPoint,
} from './dashboard.types';
import {
  appendDateRangeConditions,
  buildExecutionFilterClause,
  EXECUTION_STATUSES,
  isExecutionStatusFilter,
  parseDashboardFilters,
} from './filters';

interface RepoRow {
  id: string;
  full_name: string;
  default_branch?: string;
  selected_branches?: string[] | null;
  sync_status?: string;
  last_synced_at?: Date | string | null;
  created_at?: Date | string;
}

interface ExecutionTestResult {
  name?: string;
  file?: string;
  status?: string;
  durationMs?: number;
  errorMessage?: string;
  category?: string;
}

interface ExecutionRow {
  id: string;
  repository_id: string;
  branch: string;
  commit_sha: string | null;
  framework: string;
  language?: string;
  status: string;
  summary: Record<string, unknown> | null;
  test_results: ExecutionTestResult[] | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
}

interface GenerationTestCase {
  id?: string;
  category?: string;
  title?: string;
  filePath?: string;
  framework?: string;
  language?: string;
  validationStatus?: string;
  reviewStatus?: string;
}

interface GenerationRow {
  id: string;
  repository_id: string;
  categories: string[] | null;
  framework: string;
  language: string;
  status: string;
  validation_status: string;
  generated_tests: GenerationTestCase[] | null;
  created_at: Date | string;
}

interface IssueRow {
  id: string;
  repository_id?: string;
  execution_id?: string | null;
  title?: string;
  category: string;
  kind: string;
  severity: string;
  status: string;
  file_path?: string;
  created_at: Date | string;
}

interface RegressionRow {
  id: string;
  repository_id: string;
  mode: string;
  base_ref: string;
  head_ref: string;
  selected_tests: unknown[] | null;
  full_suite_tests: unknown[] | null;
  rationale: string;
  created_at: Date | string;
}

interface CoverageRow {
  id?: string;
  repository_id?: string;
  execution_id?: string;
  adapter?: string;
  branch?: string;
  commit_sha?: string | null;
  metrics: Record<string, unknown> | null;
  created_at: Date | string;
}

interface PrCheckRow {
  id: string;
  repository_id: string;
  pr_number: number;
  branch: string | null;
  head_sha: string;
  check_name: string;
  conclusion: string;
  tests_passed: number;
  tests_failed: number;
  tests_skipped: number;
  coverage_percent: number | string | null;
  completed_at: Date | string;
}

interface PerfRow {
  id?: string;
  repository_id?: string;
  tool?: string;
  scenario_name?: string;
  branch?: string;
  commit_sha?: string | null;
  status?: string;
  metrics: {
    responseTime?: { p95Ms?: number };
    load?: { throughputRps?: number; errorRatePercent?: number };
  } | null;
  comparison: { hasRegression?: boolean } | null;
  created_at?: Date | string;
}

interface SecRow {
  id?: string;
  status: string;
  summary: { totalFindings?: number; riskScore?: number; bySeverity?: { critical?: number } } | null;
}

interface SecFindingRow {
  id: string;
  scan_id: string;
  repository_id: string;
  scanner: string;
  category: string;
  severity: string;
  title: string;
  file_path: string;
  cve_id: string | null;
  created_at: Date | string;
}

interface HistoryRow {
  id: string;
  execution_id: string;
  repository_id: string;
  event_type: string;
  status: string;
  actor_type: string;
  actor_id: string | null;
  message: string;
  created_at: Date | string;
}

interface MemberActivityRow {
  id: string;
  role: string;
  name: string | null;
  email: string | null;
  created_at: Date | string;
}

interface InvitationActivityRow {
  id: string;
  email: string;
  role: string;
  status: string;
  created_at: Date | string;
}

interface RepoEventActivityRow {
  id: string;
  repository_id: string;
  event_type: string;
  action: string | null;
  branch: string | null;
  commit_sha: string | null;
  author_name: string | null;
  pr_number: number | null;
  commit_message: string | null;
  pr_title: string | null;
  received_at: Date | string;
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : String(value);
}

function toNullableIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function readPct(obj: Record<string, unknown> | null, key: string): number | null {
  if (!obj) return null;
  const v = obj[key];
  return typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(2)) : null;
}

function readNonNegativeInt(obj: Record<string, unknown> | null, key: string): number | null {
  if (!obj) return null;
  const v = obj[key];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

function computeTrendDirection(points: DashboardTrendPoint[]): DashboardTrendDirection {
  if (points.length < 2) return 'insufficient_data';
  const prev = points[points.length - 2].passRatePercent;
  const latest = points[points.length - 1].passRatePercent;
  if (latest > prev) return 'improving';
  if (latest < prev) return 'declining';
  return 'stable';
}

function computeDurationMs(row: ExecutionRow): number {
  const fromSummary =
    typeof row.summary?.durationMs === 'number' && Number.isFinite(row.summary.durationMs)
      ? row.summary.durationMs
      : null;
  if (fromSummary !== null && fromSummary >= 0) return Math.round(fromSummary);
  if (row.started_at && row.finished_at) {
    const start = new Date(row.started_at).getTime();
    const end = new Date(row.finished_at).getTime();
    if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
      return Math.round(end - start);
    }
  }
  const results = Array.isArray(row.test_results) ? row.test_results : [];
  return results.reduce((sum, r) => sum + (typeof r.durationMs === 'number' ? r.durationMs : 0), 0);
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async getOrganizationDashboard(
    actorUserId: string,
    rawOrgId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<DashboardAggregateResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    let filters;
    try {
      filters = parseDashboardFilters(rawQuery);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid filters');
    }

    const categoryLower = filters.category?.toLowerCase() ?? null;

    // 1. Repositories (unfiltered options list for the Repository dropdown)
    const reposRes = await this.database.query<RepoRow>(
      `SELECT id, full_name, default_branch, selected_branches, sync_status, last_synced_at, created_at
       FROM repositories
       WHERE organization_id = $1
       ORDER BY created_at DESC`,
      [organizationId],
    );
    const repositories = reposRes.rows.map((r) => ({ id: r.id, fullName: r.full_name }));

    // 2. Test Executions
    const execFilter = buildExecutionFilterClause(organizationId, filters);
    const execRes = await this.database.query<ExecutionRow>(
      `SELECT id, repository_id, branch, commit_sha, framework, language, status, summary, test_results, started_at, finished_at, created_at
       FROM test_executions
       WHERE ${execFilter.whereSql}
       ORDER BY created_at DESC
       LIMIT 200`,
      execFilter.params,
    );
    const filteredExecRows = categoryLower
      ? execRes.rows.filter((row) => {
          const results = Array.isArray(row.test_results) ? row.test_results : [];
          return results.some(
            (r) => typeof r.category === 'string' && r.category.toLowerCase() === categoryLower,
          );
        })
      : execRes.rows;
    const executionIds = filteredExecRows.map((e) => e.id);

    // 3. Generated Tests
    const genConditions: string[] = ['organization_id = $1'];
    const genParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      genParams.push(filters.repositoryId);
      genConditions.push(`repository_id = $${genParams.length}`);
    }
    if (filters.status) {
      genParams.push(filters.status);
      genConditions.push(`status = $${genParams.length}`);
    }
    appendDateRangeConditions(genConditions, genParams, 'created_at', filters);
    const genRes = await this.database.query<GenerationRow>(
      `SELECT id, repository_id, categories, framework, language, status, validation_status, generated_tests, created_at
       FROM test_generations
       WHERE ${genConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 50`,
      genParams,
    );

    // 4. Detected Issues / Bug Reports
    const statusIsExecutionStatus = Boolean(
      filters.status && isExecutionStatusFilter(filters.status),
    );
    const hasIssueExecScope = Boolean(
      filters.branch || filters.commit || statusIsExecutionStatus,
    );
    let issueRows: IssueRow[] = [];
    if (!hasIssueExecScope || executionIds.length > 0) {
      const issueConditions: string[] = ['organization_id = $1'];
      const issueParams: unknown[] = [organizationId];
      if (filters.repositoryId) {
        issueParams.push(filters.repositoryId);
        issueConditions.push(`repository_id = $${issueParams.length}`);
      }
      if (filters.category) {
        issueParams.push(filters.category);
        issueConditions.push(`LOWER(category) = LOWER($${issueParams.length})`);
      }
      if (filters.status && !statusIsExecutionStatus) {
        issueParams.push(filters.status);
        issueConditions.push(`status = $${issueParams.length}`);
      }
      if (hasIssueExecScope && executionIds.length > 0) {
        issueParams.push(executionIds);
        issueConditions.push(`execution_id = ANY($${issueParams.length}::uuid[])`);
      }
      appendDateRangeConditions(issueConditions, issueParams, 'created_at', filters);
      const issuesRes = await this.database.query<IssueRow>(
        `SELECT id, repository_id, execution_id, title, category, kind, severity, status, file_path, created_at
         FROM detected_issues
         WHERE ${issueConditions.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT 500`,
        issueParams,
      );
      issueRows = issuesRes.rows;
    }

    // 5. Regression Analysis
    const regConditions: string[] = ['organization_id = $1'];
    const regParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      regParams.push(filters.repositoryId);
      regConditions.push(`repository_id = $${regParams.length}`);
    }
    if (filters.branch) {
      regParams.push(filters.branch);
      regConditions.push(`(base_ref = $${regParams.length} OR head_ref = $${regParams.length})`);
    }
    if (filters.commit) {
      regParams.push(filters.commit);
      regConditions.push(`(base_ref = $${regParams.length} OR head_ref = $${regParams.length})`);
    }
    appendDateRangeConditions(regConditions, regParams, 'created_at', filters);
    const regRes = await this.database.query<RegressionRow>(
      `SELECT id, repository_id, mode, base_ref, head_ref, selected_tests, full_suite_tests, rationale, created_at
       FROM regression_selections
       WHERE ${regConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 50`,
      regParams,
    );

    // 6. Coverage Reports
    const covConditions: string[] = ['organization_id = $1'];
    const covParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      covParams.push(filters.repositoryId);
      covConditions.push(`repository_id = $${covParams.length}`);
    }
    if (filters.branch) {
      covParams.push(filters.branch);
      covConditions.push(`branch = $${covParams.length}`);
    }
    if (filters.commit) {
      covParams.push(filters.commit);
      covConditions.push(`commit_sha = $${covParams.length}`);
    }
    appendDateRangeConditions(covConditions, covParams, 'created_at', filters);
    const covRes = await this.database.query<CoverageRow>(
      `SELECT id, repository_id, execution_id, adapter, branch, commit_sha, metrics, created_at
       FROM coverage_reports
       WHERE ${covConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 50`,
      covParams,
    );

    // 7. PR Check Runs
    const prConditions: string[] = ['organization_id = $1'];
    const prParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      prParams.push(filters.repositoryId);
      prConditions.push(`repository_id = $${prParams.length}`);
    }
    if (filters.branch) {
      prParams.push(filters.branch);
      prConditions.push(`branch = $${prParams.length}`);
    }
    if (filters.commit) {
      prParams.push(filters.commit);
      prConditions.push(`head_sha = $${prParams.length}`);
    }
    appendDateRangeConditions(prConditions, prParams, 'completed_at', filters);
    const prRes = await this.database.query<PrCheckRow>(
      `SELECT id, repository_id, pr_number, branch, head_sha, check_name, conclusion,
              tests_passed, tests_failed, tests_skipped, coverage_percent, completed_at
       FROM pr_check_runs
       WHERE ${prConditions.join(' AND ')}
       ORDER BY completed_at DESC
       LIMIT 10`,
      prParams,
    );

    // 8. Performance Test Runs
    const perfConditions: string[] = ['organization_id = $1'];
    const perfParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      perfParams.push(filters.repositoryId);
      perfConditions.push(`repository_id = $${perfParams.length}`);
    }
    if (filters.branch) {
      perfParams.push(filters.branch);
      perfConditions.push(`branch = $${perfParams.length}`);
    }
    if (filters.commit) {
      perfParams.push(filters.commit);
      perfConditions.push(`commit_sha = $${perfParams.length}`);
    }
    if (filters.status) {
      perfParams.push(filters.status);
      perfConditions.push(`status = $${perfParams.length}`);
    }
    appendDateRangeConditions(perfConditions, perfParams, 'created_at', filters);
    const perfRes = await this.database.query<PerfRow>(
      `SELECT id, repository_id, tool, scenario_name, branch, commit_sha, status, metrics, comparison, created_at
       FROM performance_test_runs
       WHERE ${perfConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 50`,
      perfParams,
    );

    // 9. Security Scans & Findings
    const secConditions: string[] = ['organization_id = $1'];
    const secParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      secParams.push(filters.repositoryId);
      secConditions.push(`repository_id = $${secParams.length}`);
    }
    if (filters.branch) {
      secParams.push(filters.branch);
      secConditions.push(`branch = $${secParams.length}`);
    }
    if (filters.commit) {
      secParams.push(filters.commit);
      secConditions.push(`commit_sha = $${secParams.length}`);
    }
    if (filters.status) {
      secParams.push(filters.status);
      secConditions.push(`status = $${secParams.length}`);
    }
    appendDateRangeConditions(secConditions, secParams, 'created_at', filters);
    const secRes = await this.database.query<SecRow>(
      `SELECT id, status, summary
       FROM security_scans
       WHERE ${secConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 50`,
      secParams,
    );

    const scanIds = secRes.rows
      .map((s) => s.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const hasScanScopedFilter = Boolean(filters.branch || filters.commit || filters.status);

    let secFindingsRows: SecFindingRow[] = [];
    if (!hasScanScopedFilter || scanIds.length > 0) {
      const findingConditions: string[] = ['organization_id = $1'];
      const findingParams: unknown[] = [organizationId];
      if (filters.repositoryId) {
        findingParams.push(filters.repositoryId);
        findingConditions.push(`repository_id = $${findingParams.length}`);
      }
      if (filters.category) {
        findingParams.push(filters.category);
        findingConditions.push(`LOWER(category) = LOWER($${findingParams.length})`);
      }
      if (hasScanScopedFilter && scanIds.length > 0) {
        findingParams.push(scanIds);
        findingConditions.push(`scan_id = ANY($${findingParams.length}::uuid[])`);
      }
      appendDateRangeConditions(findingConditions, findingParams, 'created_at', filters);
      const secFindingsRes = await this.database.query<SecFindingRow>(
        `SELECT id, scan_id, repository_id, scanner, category, severity, title, file_path, cve_id, created_at
         FROM security_findings
         WHERE ${findingConditions.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT 25`,
        findingParams,
      );
      secFindingsRows = secFindingsRes.rows;
    }

    // 10. Test History
    const hasExecScopedFilter = Boolean(
      filters.branch || filters.commit || filters.status || categoryLower,
    );
    let historyRows: HistoryRow[] = [];
    if (!hasExecScopedFilter || executionIds.length > 0) {
      const histConditions: string[] = ['organization_id = $1'];
      const histParams: unknown[] = [organizationId];
      if (filters.repositoryId) {
        histParams.push(filters.repositoryId);
        histConditions.push(`repository_id = $${histParams.length}`);
      }
      if (filters.status) {
        histParams.push(filters.status);
        histConditions.push(`status = $${histParams.length}`);
      }
      if (hasExecScopedFilter && executionIds.length > 0) {
        histParams.push(executionIds);
        histConditions.push(`execution_id = ANY($${histParams.length}::uuid[])`);
      }
      appendDateRangeConditions(histConditions, histParams, 'created_at', filters);
      const histRes = await this.database.query<HistoryRow>(
        `SELECT id, execution_id, repository_id, event_type, status, actor_type, actor_id, message, created_at
         FROM execution_history
         WHERE ${histConditions.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT 30`,
        histParams,
      );
      historyRows = histRes.rows;
    }

    // 11. Team Activity (members + invitations + repository events)
    const eventConditions: string[] = ['organization_id = $1'];
    const eventParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      eventParams.push(filters.repositoryId);
      eventConditions.push(`repository_id = $${eventParams.length}`);
    }
    if (filters.branch) {
      eventParams.push(filters.branch);
      eventConditions.push(`branch = $${eventParams.length}`);
    }
    if (filters.commit) {
      eventParams.push(filters.commit);
      eventConditions.push(`commit_sha = $${eventParams.length}`);
    }
    appendDateRangeConditions(eventConditions, eventParams, 'received_at', filters);
    const repoEventsRes = await this.database.query<RepoEventActivityRow>(
      `SELECT id, repository_id, event_type, action, branch, commit_sha, author_name, pr_number, commit_message, pr_title, received_at
       FROM repository_events
       WHERE ${eventConditions.join(' AND ')}
       ORDER BY received_at DESC
       LIMIT 20`,
      eventParams,
    );

    let memberRows: MemberActivityRow[] = [];
    let inviteRows: InvitationActivityRow[] = [];
    const hasRepoSpecificFilter = Boolean(filters.repositoryId || filters.branch || filters.commit);
    if (!hasRepoSpecificFilter) {
      const memberConditions: string[] = ['om.organization_id = $1'];
      const memberParams: unknown[] = [organizationId];
      appendDateRangeConditions(memberConditions, memberParams, 'om.created_at', filters);
      const membersRes = await this.database.query<MemberActivityRow>(
        `SELECT om.id, om.role, u.name, u.email, om.created_at
         FROM organization_members om
         JOIN users u ON u.id = om.user_id
         WHERE ${memberConditions.join(' AND ')}
         ORDER BY om.created_at DESC
         LIMIT 15`,
        memberParams,
      );
      memberRows = membersRes.rows;

      const invConditions: string[] = ['organization_id = $1'];
      const invParams: unknown[] = [organizationId];
      appendDateRangeConditions(invConditions, invParams, 'created_at', filters);
      const invRes = await this.database.query<InvitationActivityRow>(
        `SELECT id, email, role, status, created_at
         FROM invitations
         WHERE ${invConditions.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT 15`,
        invParams,
      );
      inviteRows = invRes.rows;
    }

    // --- Aggregate execution totals, trends & failed tests ---
    let testsPassed = 0;
    let testsFailed = 0;
    let testsSkipped = 0;
    let totalDurationMs = 0;
    const trendMap = new Map<string, { totalRuns: number; passedRuns: number; failedRuns: number }>();
    const repoStatsMap = new Map<
      string,
      {
        totalRuns: number;
        passedRuns: number;
        failedRuns: number;
        testsPassed: number;
        testsFailed: number;
        testsSkipped: number;
        totalDurationMs: number;
        daily: Map<string, { totalRuns: number; passedRuns: number; failedRuns: number }>;
      }
    >();
    const recentExecutions: DashboardRecentRunItem[] = [];
    const failedTests: DashboardFailedTestItem[] = [];
    const execCountByRepo = new Map<string, number>();

    for (const row of filteredExecRows) {
      execCountByRepo.set(row.repository_id, (execCountByRepo.get(row.repository_id) ?? 0) + 1);
      const durationMs = computeDurationMs(row);
      totalDurationMs += durationMs;

      let runPassed = 0;
      let runFailed = 0;
      let runSkipped = 0;

      const results = Array.isArray(row.test_results) ? row.test_results : [];
      if (results.length > 0) {
        results.forEach((r, idx) => {
          const itemMatchesCategory =
            !categoryLower ||
            (typeof r.category === 'string' && r.category.toLowerCase() === categoryLower);
          if (!itemMatchesCategory) return;
          if (r.status === 'passed') {
            testsPassed += 1;
            runPassed += 1;
          } else if (r.status === 'failed' || r.status === 'error') {
            testsFailed += 1;
            runFailed += 1;
            if (failedTests.length < 25) {
              failedTests.push({
                id: `${row.id}:${idx}`,
                executionId: row.id,
                repositoryId: row.repository_id,
                branch: row.branch,
                commitSha: row.commit_sha,
                testName: r.name ?? `Test #${idx + 1}`,
                file: r.file ?? '',
                errorMessage: r.errorMessage ?? 'Test failed',
                durationMs: typeof r.durationMs === 'number' ? r.durationMs : 0,
                createdAt: toIso(row.created_at),
              });
            }
          } else if (r.status === 'skipped') {
            testsSkipped += 1;
            runSkipped += 1;
          }
        });
      } else {
        const sumPassed = readNonNegativeInt(row.summary, 'passed');
        const sumFailed = readNonNegativeInt(row.summary, 'failed');
        const sumSkipped = readNonNegativeInt(row.summary, 'skipped');
        if (sumPassed !== null || sumFailed !== null || sumSkipped !== null) {
          runPassed = sumPassed ?? 0;
          runFailed = sumFailed ?? 0;
          runSkipped = sumSkipped ?? 0;
          testsPassed += runPassed;
          testsFailed += runFailed;
          testsSkipped += runSkipped;
          if (runFailed > 0 && !categoryLower && failedTests.length < 25) {
            failedTests.push({
              id: `${row.id}:run`,
              executionId: row.id,
              repositoryId: row.repository_id,
              branch: row.branch,
              commitSha: row.commit_sha,
              testName: `${row.framework} execution`,
              file: '',
              errorMessage: `${runFailed} test(s) failed`,
              durationMs,
              createdAt: toIso(row.created_at),
            });
          }
        } else if (row.status === 'completed') {
          testsPassed += 1;
          runPassed += 1;
        } else if (row.status === 'failed' || row.status === 'timeout') {
          testsFailed += 1;
          runFailed += 1;
          if (!categoryLower && failedTests.length < 25) {
            failedTests.push({
              id: `${row.id}:run`,
              executionId: row.id,
              repositoryId: row.repository_id,
              branch: row.branch,
              commitSha: row.commit_sha,
              testName: `${row.framework} execution`,
              file: '',
              errorMessage: `Execution ended with status ${row.status}`,
              durationMs,
              createdAt: toIso(row.created_at),
            });
          }
        }
      }

      const day = toIso(row.created_at).slice(0, 10);
      const bucket = trendMap.get(day) ?? { totalRuns: 0, passedRuns: 0, failedRuns: 0 };
      bucket.totalRuns += 1;
      if (row.status === 'completed') bucket.passedRuns += 1;
      else if (row.status === 'failed' || row.status === 'timeout') bucket.failedRuns += 1;
      trendMap.set(day, bucket);

      const repoStats = repoStatsMap.get(row.repository_id) ?? {
        totalRuns: 0,
        passedRuns: 0,
        failedRuns: 0,
        testsPassed: 0,
        testsFailed: 0,
        testsSkipped: 0,
        totalDurationMs: 0,
        daily: new Map<string, { totalRuns: number; passedRuns: number; failedRuns: number }>(),
      };
      repoStats.totalRuns += 1;
      if (row.status === 'completed') repoStats.passedRuns += 1;
      else if (row.status === 'failed' || row.status === 'timeout') repoStats.failedRuns += 1;
      repoStats.testsPassed += runPassed;
      repoStats.testsFailed += runFailed;
      repoStats.testsSkipped += runSkipped;
      repoStats.totalDurationMs += durationMs;
      const repoBucket = repoStats.daily.get(day) ?? {
        totalRuns: 0,
        passedRuns: 0,
        failedRuns: 0,
      };
      repoBucket.totalRuns += 1;
      if (row.status === 'completed') repoBucket.passedRuns += 1;
      else if (row.status === 'failed' || row.status === 'timeout') repoBucket.failedRuns += 1;
      repoStats.daily.set(day, repoBucket);
      repoStatsMap.set(row.repository_id, repoStats);

      if (recentExecutions.length < 15) {
        recentExecutions.push({
          id: row.id,
          repositoryId: row.repository_id,
          branch: row.branch,
          commitSha: row.commit_sha,
          framework: row.framework,
          language: row.language,
          status: row.status,
          durationMs,
          testsPassed: runPassed,
          testsFailed: runFailed,
          testsSkipped: runSkipped,
          createdAt: toIso(row.created_at),
        });
      }
    }

    const testsTotal = testsPassed + testsFailed + testsSkipped;
    const passRatePercent =
      testsTotal > 0 ? Number(((testsPassed / testsTotal) * 100).toFixed(2)) : 0;
    const avgDurationMs =
      filteredExecRows.length > 0 ? Math.round(totalDurationMs / filteredExecRows.length) : 0;

    const trends: DashboardTrendPoint[] = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, b]) => ({
        date,
        totalRuns: b.totalRuns,
        passedRuns: b.passedRuns,
        failedRuns: b.failedRuns,
        passRatePercent:
          b.totalRuns > 0 ? Number(((b.passedRuns / b.totalRuns) * 100).toFixed(2)) : 0,
      }));

    // --- Generated Tests aggregation ---
    let generatedRunsCount = 0;
    let generatedTotalCount = 0;
    let generatedApprovedCount = 0;
    let generatedValidCount = 0;
    const generatedItems: DashboardGeneratedTestItem[] = [];

    for (const gen of genRes.rows) {
      const cases = Array.isArray(gen.generated_tests) ? gen.generated_tests : [];
      const rowMatchesCategory =
        !categoryLower ||
        (Array.isArray(gen.categories) &&
          gen.categories.some((c) => typeof c === 'string' && c.toLowerCase() === categoryLower));
      let matchedInBatch = 0;
      if (cases.length > 0) {
        for (const tc of cases) {
          const tcCategory = typeof tc.category === 'string' ? tc.category : (gen.categories?.[0] ?? 'unit');
          if (categoryLower && tcCategory.toLowerCase() !== categoryLower) continue;
          matchedInBatch += 1;
          generatedTotalCount += 1;
          if (tc.reviewStatus === 'approved' || gen.status === 'approved') generatedApprovedCount += 1;
          if ((tc.validationStatus ?? gen.validation_status) === 'valid') generatedValidCount += 1;
          if (generatedItems.length < 25) {
            generatedItems.push({
              id: `${gen.id}:${tc.id ?? generatedItems.length}`,
              generationId: gen.id,
              repositoryId: gen.repository_id,
              category: tcCategory,
              title: tc.title ?? `Generated ${tcCategory} test`,
              filePath: tc.filePath ?? '',
              framework: tc.framework ?? gen.framework,
              language: tc.language ?? gen.language,
              status: tc.reviewStatus ?? gen.status,
              validationStatus: tc.validationStatus ?? gen.validation_status,
              createdAt: toIso(gen.created_at),
            });
          }
        }
      } else if (rowMatchesCategory) {
        matchedInBatch = 1;
        generatedTotalCount += 1;
        if (gen.status === 'approved') generatedApprovedCount += 1;
        if (gen.validation_status === 'valid') generatedValidCount += 1;
      }
      if (matchedInBatch > 0) {
        generatedRunsCount += 1;
      }
    }

    // --- Issues breakdown ---
    const bySeverity: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    };
    const categoryMap = new Map<string, { count: number; severityHighPlus: number }>();
    const openIssuesByRepo = new Map<string, number>();
    const resolvedIssuesByRepo = new Map<string, number>();
    let openCount = 0;
    let resolvedCount = 0;
    let newIssuesCount = 0;
    let confirmedCount = 0;
    let aiPotentialCount = 0;
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentIssues: DashboardIssueItem[] = [];

    for (const issue of issueRows) {
      const sev = issue.severity as keyof typeof bySeverity;
      if (sev in bySeverity) bySeverity[sev] += 1;
      if (issue.status === 'resolved' || issue.status === 'dismissed') {
        resolvedCount += 1;
        if (issue.repository_id) {
          resolvedIssuesByRepo.set(
            issue.repository_id,
            (resolvedIssuesByRepo.get(issue.repository_id) ?? 0) + 1,
          );
        }
      } else {
        openCount += 1;
        if (issue.repository_id) {
          openIssuesByRepo.set(
            issue.repository_id,
            (openIssuesByRepo.get(issue.repository_id) ?? 0) + 1,
          );
        }
      }
      if (issue.kind === 'confirmed_failure') confirmedCount += 1;
      else aiPotentialCount += 1;
      const createdMs = new Date(issue.created_at).getTime();
      if (!Number.isNaN(createdMs) && createdMs >= sevenDaysAgo) newIssuesCount += 1;

      const cat = categoryMap.get(issue.category) ?? { count: 0, severityHighPlus: 0 };
      cat.count += 1;
      if (issue.severity === 'critical' || issue.severity === 'high') {
        cat.severityHighPlus += 1;
      }
      categoryMap.set(issue.category, cat);

      if (recentIssues.length < 25) {
        recentIssues.push({
          id: issue.id,
          repositoryId: issue.repository_id ?? '',
          executionId: issue.execution_id ?? null,
          title: issue.title ?? `${issue.category} issue`,
          category: issue.category,
          kind: issue.kind,
          severity: issue.severity,
          status: issue.status,
          filePath: issue.file_path ?? '',
          createdAt: toIso(issue.created_at),
        });
      }
    }

    const byCategory: DashboardModuleBreakdown[] = Array.from(categoryMap.entries())
      .map(([category, v]) => ({ category, count: v.count, severityHighPlus: v.severityHighPlus }))
      .sort((a, b) => b.count - a.count);

    // --- Repositories section items (filtered by repositoryId & branch when set) ---
    const repositoryItems: DashboardRepositoryItem[] = reposRes.rows
      .filter((r) => {
        if (filters.repositoryId && r.id !== filters.repositoryId) return false;
        if (filters.branch) {
          const branches = Array.isArray(r.selected_branches) ? r.selected_branches : [];
          if (r.default_branch !== filters.branch && !branches.includes(filters.branch)) {
            return false;
          }
        }
        return true;
      })
      .map((r) => ({
        id: r.id,
        fullName: r.full_name,
        defaultBranch: r.default_branch ?? 'main',
        selectedBranches: Array.isArray(r.selected_branches) ? r.selected_branches : ['main'],
        syncStatus: r.sync_status ?? 'idle',
        lastSyncedAt: toNullableIso(r.last_synced_at),
        executionsCount: execCountByRepo.get(r.id) ?? 0,
        openIssuesCount: openIssuesByRepo.get(r.id) ?? 0,
      }));

    // --- Regression analysis ---
    const regressionItems: DashboardRegressionItem[] = regRes.rows.map((r) => ({
      id: r.id,
      repositoryId: r.repository_id,
      mode: r.mode,
      baseRef: r.base_ref,
      headRef: r.head_ref,
      selectedCount: Array.isArray(r.selected_tests) ? r.selected_tests.length : 0,
      fullSuiteCount: Array.isArray(r.full_suite_tests) ? r.full_suite_tests.length : 0,
      rationale: r.rationale,
      createdAt: toIso(r.created_at),
    }));
    const smartRunsCount = regressionItems.filter((r) => r.mode === 'smart').length;
    const fullRunsCount = regressionItems.filter((r) => r.mode === 'full').length;

    // --- Coverage ---
    const latestCov = covRes.rows[0]?.metrics ?? null;
    const recentCoverageReports: DashboardCoverageReportItem[] = covRes.rows
      .slice(0, 15)
      .map((c, idx) => ({
        id: c.id ?? `cov-${idx}`,
        repositoryId: c.repository_id ?? '',
        executionId: c.execution_id ?? '',
        adapter: c.adapter ?? 'coverage',
        branch: c.branch ?? 'main',
        commitSha: c.commit_sha ?? null,
        linePercent: readPct(c.metrics, 'linePercent') ?? readPct(c.metrics, 'lineCoverage'),
        branchPercent: readPct(c.metrics, 'branchPercent') ?? readPct(c.metrics, 'branchCoverage'),
        functionPercent:
          readPct(c.metrics, 'functionPercent') ?? readPct(c.metrics, 'functionCoverage'),
        createdAt: toIso(c.created_at),
      }));

    // --- Performance ---
    const p95Values = perfRes.rows
      .map((r) => r.metrics?.responseTime?.p95Ms)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const rpsValues = perfRes.rows
      .map((r) => r.metrics?.load?.throughputRps)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const regressionsDetected = perfRes.rows.filter((r) => r.comparison?.hasRegression).length;
    const recentPerfRuns: DashboardPerformanceRunItem[] = perfRes.rows
      .slice(0, 15)
      .map((r, idx) => ({
        id: r.id ?? `perf-${idx}`,
        repositoryId: r.repository_id ?? '',
        tool: r.tool ?? 'k6',
        scenarioName: r.scenario_name ?? 'Load test',
        branch: r.branch ?? 'main',
        commitSha: r.commit_sha ?? null,
        status: r.status ?? 'completed',
        p95LatencyMs:
          typeof r.metrics?.responseTime?.p95Ms === 'number'
            ? Number(r.metrics.responseTime.p95Ms.toFixed(2))
            : null,
        throughputRps:
          typeof r.metrics?.load?.throughputRps === 'number'
            ? Number(r.metrics.load.throughputRps.toFixed(2))
            : null,
        errorRatePercent:
          typeof r.metrics?.load?.errorRatePercent === 'number'
            ? Number(r.metrics.load.errorRatePercent.toFixed(2))
            : null,
        hasRegression: Boolean(r.comparison?.hasRegression),
        createdAt: toIso(r.created_at),
      }));

    // --- Security ---
    let secFindingsCount = 0;
    let blockedScansCount = 0;
    let criticalFindingsCount = 0;
    for (const s of secRes.rows) {
      secFindingsCount += Number(s.summary?.totalFindings ?? 0);
      criticalFindingsCount += Number(s.summary?.bySeverity?.critical ?? 0);
      if (s.status === 'blocked') blockedScansCount += 1;
    }
    const recentFindings: DashboardSecurityFindingItem[] = secFindingsRows.map((f) => ({
      id: f.id,
      scanId: f.scan_id,
      repositoryId: f.repository_id,
      scanner: f.scanner,
      category: f.category,
      severity: f.severity,
      title: f.title,
      filePath: f.file_path,
      cveId: f.cve_id,
      createdAt: toIso(f.created_at),
    }));

    // --- Test History ---
    const testHistory: DashboardTestHistoryItem[] = historyRows.map((h) => ({
      id: h.id,
      executionId: h.execution_id,
      repositoryId: h.repository_id,
      eventType: h.event_type,
      status: h.status,
      actorType: h.actor_type,
      actorId: h.actor_id,
      message: h.message,
      createdAt: toIso(h.created_at),
    }));

    // --- Team Activity ---
    const teamActivity: DashboardTeamActivityItem[] = [
      ...repoEventsRes.rows.map((ev) => ({
        id: `event:${ev.id}`,
        type: 'repository_event' as const,
        title: ev.pr_number
          ? `PR #${ev.pr_number} ${ev.action ?? ev.event_type}`
          : `${ev.event_type}${ev.branch ? ` on ${ev.branch}` : ''}`,
        actor: ev.author_name ?? 'GitHub',
        detail: ev.pr_title ?? ev.commit_message ?? ev.commit_sha ?? 'Repository event recorded',
        repositoryId: ev.repository_id,
        timestamp: toIso(ev.received_at),
      })),
      ...memberRows.map((m) => ({
        id: `member:${m.id}`,
        type: 'member_joined' as const,
        title: `${m.name ?? m.email ?? 'Member'} joined as ${m.role}`,
        actor: m.name ?? m.email ?? 'Team member',
        detail: m.email ?? '',
        timestamp: toIso(m.created_at),
      })),
      ...inviteRows.map((inv) => ({
        id: `invite:${inv.id}`,
        type: 'invitation' as const,
        title: `Invitation ${inv.status}: ${inv.email}`,
        actor: inv.email,
        detail: `Role: ${inv.role}`,
        timestamp: toIso(inv.created_at),
      })),
    ]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 25);

    // --- PR checks ---
    const recentPrStatuses: DashboardPrStatusItem[] = prRes.rows.map((p) => ({
      id: p.id,
      repositoryId: p.repository_id,
      prNumber: p.pr_number,
      branch: p.branch,
      headSha: p.head_sha,
      checkName: p.check_name,
      conclusion: p.conclusion,
      testsPassed: p.tests_passed,
      testsFailed: p.tests_failed,
      testsSkipped: p.tests_skipped,
      coveragePercent: p.coverage_percent !== null ? Number(p.coverage_percent) : null,
      completedAt: toIso(p.completed_at),
    }));

    // --- Repository quality trends ---
    const latestCoverageByRepo = new Map<string, number | null>();
    for (const cov of covRes.rows) {
      if (cov.repository_id && !latestCoverageByRepo.has(cov.repository_id)) {
        latestCoverageByRepo.set(
          cov.repository_id,
          readPct(cov.metrics, 'linePercent') ?? readPct(cov.metrics, 'lineCoverage'),
        );
      }
    }
    const latestPrByRepo = new Map<string, DashboardPrStatusItem>();
    for (const pr of recentPrStatuses) {
      if (!latestPrByRepo.has(pr.repositoryId)) {
        latestPrByRepo.set(pr.repositoryId, pr);
      }
    }
    const repositoryTrends: DashboardRepositoryTrendItem[] = repositoryItems
      .map((repo) => {
        const stats = repoStatsMap.get(repo.id);
        const totalRuns = stats?.totalRuns ?? 0;
        const passedRuns = stats?.passedRuns ?? 0;
        const failedRuns = stats?.failedRuns ?? 0;
        const repoTestsPassed = stats?.testsPassed ?? 0;
        const repoTestsFailed = stats?.testsFailed ?? 0;
        const repoTestsSkipped = stats?.testsSkipped ?? 0;
        const repoTestsTotal = repoTestsPassed + repoTestsFailed + repoTestsSkipped;
        const avgDur = totalRuns > 0 ? Math.round((stats?.totalDurationMs ?? 0) / totalRuns) : 0;
        const points: DashboardTrendPoint[] = stats
          ? Array.from(stats.daily.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([date, b]) => ({
                date,
                totalRuns: b.totalRuns,
                passedRuns: b.passedRuns,
                failedRuns: b.failedRuns,
                passRatePercent:
                  b.totalRuns > 0 ? Number(((b.passedRuns / b.totalRuns) * 100).toFixed(2)) : 0,
              }))
          : [];
        const latestCovPct = latestCoverageByRepo.get(repo.id) ?? null;
        const latestPr = latestPrByRepo.get(repo.id) ?? null;
        const resolvedForRepo = resolvedIssuesByRepo.get(repo.id) ?? 0;
        return {
          repositoryId: repo.id,
          fullName: repo.fullName,
          totalRuns,
          passedRuns,
          failedRuns,
          testsPassed: repoTestsPassed,
          testsFailed: repoTestsFailed,
          testsSkipped: repoTestsSkipped,
          passRatePercent:
            repoTestsTotal > 0 ? Number(((repoTestsPassed / repoTestsTotal) * 100).toFixed(2)) : 0,
          avgDurationMs: avgDur,
          latestCoveragePercent: latestCovPct,
          openIssuesCount: repo.openIssuesCount,
          resolvedIssuesCount: resolvedForRepo,
          trendDirection: computeTrendDirection(points),
          latestPrNumber: latestPr?.prNumber ?? null,
          latestPrConclusion: latestPr?.conclusion ?? null,
          points,
        };
      })
      .filter(
        (item) =>
          item.totalRuns > 0 ||
          item.openIssuesCount > 0 ||
          item.resolvedIssuesCount > 0 ||
          item.latestCoveragePercent !== null ||
          item.latestPrNumber !== null,
      )
      .sort((a, b) => b.totalRuns - a.totalRuns || a.fullName.localeCompare(b.fullName));

    // --- Available filter options from loaded organization records ---
    const branchSet = new Set<string>();
    const commitSet = new Set<string>();
    const categorySet = new Set<string>();
    const statusSet = new Set<string>(EXECUTION_STATUSES);
    statusSet.add('open');
    statusSet.add('resolved');
    const addIfPresent = (target: Set<string>, value: unknown) => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length > 0) target.add(trimmed);
      }
    };
    for (const r of reposRes.rows) {
      addIfPresent(branchSet, r.default_branch);
      if (Array.isArray(r.selected_branches)) {
        for (const b of r.selected_branches) addIfPresent(branchSet, b);
      }
    }
    for (const ex of execRes.rows) {
      addIfPresent(branchSet, ex.branch);
      addIfPresent(commitSet, ex.commit_sha);
      addIfPresent(statusSet, ex.status);
      if (Array.isArray(ex.test_results)) {
        for (const tr of ex.test_results) addIfPresent(categorySet, tr.category);
      }
    }
    for (const gen of genRes.rows) {
      if (Array.isArray(gen.categories)) {
        for (const c of gen.categories) addIfPresent(categorySet, c);
      }
      if (Array.isArray(gen.generated_tests)) {
        for (const tc of gen.generated_tests) addIfPresent(categorySet, tc.category);
      }
    }
    for (const issue of issueRows) {
      addIfPresent(categorySet, issue.category);
      addIfPresent(statusSet, issue.status);
    }
    for (const reg of regRes.rows) {
      addIfPresent(branchSet, reg.base_ref);
      addIfPresent(branchSet, reg.head_ref);
    }
    for (const cov of covRes.rows) {
      addIfPresent(branchSet, cov.branch);
      addIfPresent(commitSet, cov.commit_sha);
    }
    for (const pr of prRes.rows) {
      addIfPresent(branchSet, pr.branch);
      addIfPresent(commitSet, pr.head_sha);
    }
    for (const perf of perfRes.rows) {
      addIfPresent(branchSet, perf.branch);
      addIfPresent(commitSet, perf.commit_sha);
      addIfPresent(statusSet, perf.status);
    }
    for (const sec of secRes.rows) addIfPresent(statusSet, sec.status);
    for (const f of secFindingsRows) addIfPresent(categorySet, f.category);
    for (const ev of repoEventsRes.rows) {
      addIfPresent(branchSet, ev.branch);
      addIfPresent(commitSet, ev.commit_sha);
    }
    const filterOptions: DashboardFilterOptions = {
      branches: Array.from(branchSet).sort((a, b) => a.localeCompare(b)),
      commits: Array.from(commitSet).sort((a, b) => a.localeCompare(b)),
      categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
      statuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b)),
    };

    const hasActivityData =
      filteredExecRows.length > 0 ||
      generatedRunsCount > 0 ||
      issueRows.length > 0 ||
      regRes.rows.length > 0 ||
      covRes.rows.length > 0 ||
      prRes.rows.length > 0 ||
      perfRes.rows.length > 0 ||
      secRes.rows.length > 0 ||
      historyRows.length > 0 ||
      secFindingsRows.length > 0;

    const sections: Record<DashboardSectionKey, DashboardSectionMeta> = {
      overview: { hasData: hasActivityData, count: filteredExecRows.length + issueRows.length },
      repositories: { hasData: repositoryItems.length > 0, count: repositoryItems.length },
      executions: { hasData: recentExecutions.length > 0, count: filteredExecRows.length },
      generatedTests: { hasData: generatedTotalCount > 0, count: generatedTotalCount },
      failedTests: { hasData: failedTests.length > 0, count: failedTests.length },
      bugReports: { hasData: issueRows.length > 0, count: issueRows.length },
      regressionAnalysis: { hasData: regressionItems.length > 0, count: regressionItems.length },
      coverage: { hasData: covRes.rows.length > 0, count: covRes.rows.length },
      performanceReports: { hasData: perfRes.rows.length > 0, count: perfRes.rows.length },
      securityFindings: {
        hasData: secRes.rows.length > 0 || recentFindings.length > 0,
        count: Math.max(secFindingsCount, recentFindings.length),
      },
      testHistory: { hasData: testHistory.length > 0, count: testHistory.length },
      teamActivity: { hasData: teamActivity.length > 0, count: teamActivity.length },
    };

    const hasData = hasActivityData;

    return {
      organizationId,
      filters,
      filterOptions,
      repositories,
      repositoryItems,
      totals: {
        repositoriesCount: repositoryItems.length,
        executionsCount: filteredExecRows.length,
        testsTotal,
        testsPassed,
        testsFailed,
        testsSkipped,
        passRatePercent,
        avgDurationMs,
        totalDurationMs,
      },
      generatedTests: {
        runsCount: generatedRunsCount,
        totalCount: generatedTotalCount,
        approvedCount: generatedApprovedCount,
        validCount: generatedValidCount,
        items: generatedItems,
      },
      failedTests,
      coverage: {
        latestLinePercent: readPct(latestCov, 'linePercent') ?? readPct(latestCov, 'lineCoverage'),
        latestBranchPercent:
          readPct(latestCov, 'branchPercent') ?? readPct(latestCov, 'branchCoverage'),
        latestFunctionPercent:
          readPct(latestCov, 'functionPercent') ?? readPct(latestCov, 'functionCoverage'),
        reportsCount: covRes.rows.length,
        recentReports: recentCoverageReports,
      },
      issues: {
        total: issueRows.length,
        openCount,
        resolvedCount,
        newIssuesCount,
        confirmedCount,
        aiPotentialCount,
        bySeverity,
        byCategory,
        recentIssues,
      },
      regression: {
        runsCount: regressionItems.length,
        smartRunsCount,
        fullRunsCount,
        items: regressionItems,
      },
      performance: {
        runsCount: perfRes.rows.length,
        avgP95LatencyMs:
          p95Values.length > 0
            ? Number((p95Values.reduce((a, b) => a + b, 0) / p95Values.length).toFixed(2))
            : null,
        avgThroughputRps:
          rpsValues.length > 0
            ? Number((rpsValues.reduce((a, b) => a + b, 0) / rpsValues.length).toFixed(2))
            : null,
        regressionsDetected,
        recentRuns: recentPerfRuns,
      },
      security: {
        scansCount: secRes.rows.length,
        findingsCount: secFindingsCount,
        blockedScansCount,
        criticalFindingsCount,
        latestRiskScore:
          typeof secRes.rows[0]?.summary?.riskScore === 'number'
            ? secRes.rows[0].summary.riskScore
            : null,
        recentFindings,
      },
      testHistory,
      teamActivity,
      trends,
      repositoryTrends,
      latestPrStatus: recentPrStatuses[0] ?? null,
      recentPrStatuses,
      recentExecutions,
      sections,
      hasData,
      generatedAt: new Date().toISOString(),
    };
  }
}
