import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import type {
  DashboardAggregateResponse,
  DashboardModuleBreakdown,
  DashboardPrStatusItem,
  DashboardRecentRunItem,
  DashboardTrendPoint,
} from './dashboard.types';
import { buildExecutionFilterClause, parseDashboardFilters } from './filters';

interface ExecutionRow {
  id: string;
  repository_id: string;
  branch: string;
  commit_sha: string | null;
  framework: string;
  status: string;
  summary: Record<string, unknown> | null;
  test_results: Array<{ status?: string; durationMs?: number }> | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
}

interface IssueRow {
  id: string;
  category: string;
  kind: string;
  severity: string;
  status: string;
  created_at: Date | string;
}

interface CoverageRow {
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
  metrics: { responseTime?: { p95Ms?: number }; load?: { throughputRps?: number } } | null;
  comparison: { hasRegression?: boolean } | null;
}

interface SecRow {
  status: string;
  summary: { totalFindings?: number; riskScore?: number; bySeverity?: { critical?: number } } | null;
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : String(value);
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

    const reposRes = await this.database.query<{ id: string; full_name: string }>(
      `SELECT id, full_name FROM repositories WHERE organization_id = $1 ORDER BY created_at DESC`,
      [organizationId],
    );
    const repositories = reposRes.rows.map((r) => ({ id: r.id, fullName: r.full_name }));

    const execFilter = buildExecutionFilterClause(organizationId, filters);
    const execRes = await this.database.query<ExecutionRow>(
      `SELECT id, repository_id, branch, commit_sha, framework, status, summary, test_results, started_at, finished_at, created_at
       FROM test_executions
       WHERE ${execFilter.whereSql}
       ORDER BY created_at DESC
       LIMIT 200`,
      execFilter.params,
    );

    const issueConditions: string[] = ['organization_id = $1'];
    const issueParams: unknown[] = [organizationId];
    if (filters.repositoryId) {
      issueParams.push(filters.repositoryId);
      issueConditions.push(`repository_id = $${issueParams.length}`);
    }
    if (filters.category) {
      issueParams.push(filters.category);
      issueConditions.push(`category = $${issueParams.length}`);
    }
    if (filters.status) {
      issueParams.push(filters.status);
      issueConditions.push(`status = $${issueParams.length}`);
    }
    if (filters.fromDate) {
      const d = new Date(filters.fromDate);
      if (!Number.isNaN(d.getTime())) {
        issueParams.push(d.toISOString());
        issueConditions.push(`created_at >= $${issueParams.length}::timestamptz`);
      }
    }
    if (filters.toDate) {
      const d = new Date(filters.toDate);
      if (!Number.isNaN(d.getTime())) {
        issueParams.push(d.toISOString());
        issueConditions.push(`created_at <= $${issueParams.length}::timestamptz`);
      }
    }
    const issuesRes = await this.database.query<IssueRow>(
      `SELECT id, category, kind, severity, status, created_at
       FROM detected_issues
       WHERE ${issueConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 500`,
      issueParams,
    );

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
    const covRes = await this.database.query<CoverageRow>(
      `SELECT metrics, created_at
       FROM coverage_reports
       WHERE ${covConditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 50`,
      covParams,
    );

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
    const prRes = await this.database.query<PrCheckRow>(
      `SELECT id, repository_id, pr_number, branch, head_sha, check_name, conclusion,
              tests_passed, tests_failed, tests_skipped, coverage_percent, completed_at
       FROM pr_check_runs
       WHERE ${prConditions.join(' AND ')}
       ORDER BY completed_at DESC
       LIMIT 10`,
      prParams,
    );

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
    const perfRes = await this.database.query<PerfRow>(
      `SELECT metrics, comparison FROM performance_test_runs WHERE ${perfConditions.join(' AND ')} ORDER BY created_at DESC LIMIT 50`,
      perfParams,
    );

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
    const secRes = await this.database.query<SecRow>(
      `SELECT status, summary FROM security_scans WHERE ${secConditions.join(' AND ')} ORDER BY created_at DESC LIMIT 50`,
      secParams,
    );

    // Aggregate execution totals & trends
    let testsPassed = 0;
    let testsFailed = 0;
    let testsSkipped = 0;
    let totalDurationMs = 0;
    const trendMap = new Map<string, { totalRuns: number; passedRuns: number; failedRuns: number }>();

    const recentExecutions: DashboardRecentRunItem[] = [];

    for (const row of execRes.rows) {
      const durationMs = computeDurationMs(row);
      totalDurationMs += durationMs;

      const results = Array.isArray(row.test_results) ? row.test_results : [];
      if (results.length > 0) {
        for (const r of results) {
          if (r.status === 'passed') testsPassed += 1;
          else if (r.status === 'failed' || r.status === 'error') testsFailed += 1;
          else if (r.status === 'skipped') testsSkipped += 1;
        }
      } else if (row.status === 'completed') {
        testsPassed += 1;
      } else if (row.status === 'failed' || row.status === 'timeout') {
        testsFailed += 1;
      }

      const day = toIso(row.created_at).slice(0, 10);
      const bucket = trendMap.get(day) ?? { totalRuns: 0, passedRuns: 0, failedRuns: 0 };
      bucket.totalRuns += 1;
      if (row.status === 'completed') bucket.passedRuns += 1;
      else if (row.status === 'failed' || row.status === 'timeout') bucket.failedRuns += 1;
      trendMap.set(day, bucket);

      if (recentExecutions.length < 10) {
        recentExecutions.push({
          id: row.id,
          repositoryId: row.repository_id,
          branch: row.branch,
          commitSha: row.commit_sha,
          framework: row.framework,
          status: row.status,
          durationMs,
          createdAt: toIso(row.created_at),
        });
      }
    }

    const testsTotal = testsPassed + testsFailed + testsSkipped;
    const passRatePercent =
      testsTotal > 0 ? Number(((testsPassed / testsTotal) * 100).toFixed(2)) : 0;
    const avgDurationMs =
      execRes.rows.length > 0 ? Math.round(totalDurationMs / execRes.rows.length) : 0;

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

    // Issues breakdown
    const bySeverity: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    };
    const categoryMap = new Map<string, { count: number; severityHighPlus: number }>();
    let openCount = 0;
    let resolvedCount = 0;
    let newIssuesCount = 0;
    let confirmedCount = 0;
    let aiPotentialCount = 0;
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    for (const issue of issuesRes.rows) {
      const sev = issue.severity as keyof typeof bySeverity;
      if (sev in bySeverity) bySeverity[sev] += 1;
      if (issue.status === 'resolved' || issue.status === 'dismissed') resolvedCount += 1;
      else openCount += 1;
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
    }

    const byCategory: DashboardModuleBreakdown[] = Array.from(categoryMap.entries())
      .map(([category, v]) => ({ category, count: v.count, severityHighPlus: v.severityHighPlus }))
      .sort((a, b) => b.count - a.count);

    // Coverage
    const latestCov = covRes.rows[0]?.metrics ?? null;
    const readPct = (obj: Record<string, unknown> | null, key: string): number | null => {
      if (!obj) return null;
      const v = obj[key];
      return typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(2)) : null;
    };

    // Performance
    const p95Values = perfRes.rows
      .map((r) => r.metrics?.responseTime?.p95Ms)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const rpsValues = perfRes.rows
      .map((r) => r.metrics?.load?.throughputRps)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const regressionsDetected = perfRes.rows.filter((r) => r.comparison?.hasRegression).length;

    // Security
    let secFindingsCount = 0;
    let blockedScansCount = 0;
    let criticalFindingsCount = 0;
    for (const s of secRes.rows) {
      secFindingsCount += Number(s.summary?.totalFindings ?? 0);
      criticalFindingsCount += Number(s.summary?.bySeverity?.critical ?? 0);
      if (s.status === 'blocked') blockedScansCount += 1;
    }

    // PR checks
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

    const hasData =
      execRes.rows.length > 0 ||
      issuesRes.rows.length > 0 ||
      covRes.rows.length > 0 ||
      prRes.rows.length > 0 ||
      perfRes.rows.length > 0 ||
      secRes.rows.length > 0;

    return {
      organizationId,
      filters,
      repositories,
      totals: {
        repositoriesCount: repositories.length,
        executionsCount: execRes.rows.length,
        testsTotal,
        testsPassed,
        testsFailed,
        testsSkipped,
        passRatePercent,
        avgDurationMs,
        totalDurationMs,
      },
      coverage: {
        latestLinePercent: readPct(latestCov, 'linePercent') ?? readPct(latestCov, 'lineCoverage'),
        latestBranchPercent:
          readPct(latestCov, 'branchPercent') ?? readPct(latestCov, 'branchCoverage'),
        latestFunctionPercent:
          readPct(latestCov, 'functionPercent') ?? readPct(latestCov, 'functionCoverage'),
        reportsCount: covRes.rows.length,
      },
      issues: {
        total: issuesRes.rows.length,
        openCount,
        resolvedCount,
        newIssuesCount,
        confirmedCount,
        aiPotentialCount,
        bySeverity,
        byCategory,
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
      },
      trends,
      latestPrStatus: recentPrStatuses[0] ?? null,
      recentPrStatuses,
      recentExecutions,
      hasData,
      generatedAt: new Date().toISOString(),
    };
  }
}
