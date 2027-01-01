import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import {
  clampPerformanceLimits,
  getPerformanceAdapter,
  type PerformanceLimits,
  type PerformanceTool,
} from './adapters';
import { computePerformanceMetrics, type PerformanceMetricsSnapshot } from './metrics';
import {
  comparePerformanceRunsSchema,
  createPerformanceRunSchema,
  performanceThresholdsQuerySchema,
} from './performance.schemas';
import type {
  PerformanceComparisonReportResponse,
  PerformanceRunListResponse,
  PerformanceRunResponse,
  PerformanceRunStatus,
} from './performance.types';
import {
  buildPerformanceReport,
  comparePerformanceMetrics,
  DEFAULT_PERFORMANCE_THRESHOLDS,
  type PerformanceRegressionComparison,
  type PerformanceReport,
  type PerformanceThresholds,
} from './report';

interface PerformanceRunRow {
  id: string;
  organization_id: string;
  repository_id: string;
  triggered_by: string | null;
  baseline_run_id: string | null;
  tool: string;
  scenario_name: string;
  target_url: string | null;
  branch: string;
  commit_sha: string | null;
  status: string;
  environment: string;
  limits: PerformanceLimits | null;
  command: string[] | null;
  metrics: PerformanceMetricsSnapshot | null;
  comparison: PerformanceRegressionComparison | null;
  report: PerformanceReport | null;
  error: string | null;
  started_at: Date | string;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toResponse(row: PerformanceRunRow): PerformanceRunResponse {
  const limits = clampPerformanceLimits(row.limits ?? undefined);
  const metrics =
    row.metrics ?? computePerformanceMetrics({}, limits);
  const comparison = row.comparison ?? null;
  const report = row.report ?? buildPerformanceReport(metrics, comparison);
  return {
    id: row.id,
    runId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    triggeredBy: row.triggered_by,
    baselineRunId: row.baseline_run_id,
    tool: (row.tool === 'locust' ? 'locust' : 'k6') as PerformanceTool,
    scenarioName: row.scenario_name,
    targetUrl: row.target_url,
    branch: row.branch,
    commitSha: row.commit_sha,
    status: (row.status as PerformanceRunStatus) || 'completed',
    environment: row.environment,
    limits,
    command: Array.isArray(row.command) ? row.command : [],
    metrics,
    comparison,
    report,
    error: row.error ?? null,
    startedAt: toIso(row.started_at) ?? new Date().toISOString(),
    finishedAt: toIso(row.finished_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class PerformanceService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      full_name: string;
      default_branch: string | null;
    }>(
      `SELECT id, organization_id, full_name, default_branch FROM repositories WHERE id = $1 LIMIT 1`,
      [repositoryId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found');
    }
    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      repo.organization_id,
    );
    return { repo, role: membership.role };
  }

  async runPerformanceTest(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<PerformanceRunResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot run performance tests');
    }

    const parsed = createPerformanceRunSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid performance test payload',
        errors: details,
      });
    }

    const input = parsed.data;
    const limits = clampPerformanceLimits(input.limits);
    const targetUrl = input.targetUrl ?? 'https://staging.example.invalid/health';
    const adapter = getPerformanceAdapter(input.tool);
    const plan = adapter.buildExecutionPlan({
      tool: input.tool,
      targetUrl,
      scenarioName: input.scenarioName,
      scriptPath: input.scriptPath,
      limits,
    });

    const metrics = computePerformanceMetrics(input.metrics ?? {}, limits);

    let baselineRow: PerformanceRunRow | undefined;
    if (input.baselineRunId) {
      const baseRes = await this.database.query<PerformanceRunRow>(
        `SELECT * FROM performance_test_runs
         WHERE id = $1 AND repository_id = $2 AND organization_id = $3
         LIMIT 1`,
        [input.baselineRunId, repo.id, repo.organization_id],
      );
      baselineRow = baseRes.rows[0];
      if (!baselineRow) {
        throw new NotFoundException('Baseline performance run not found');
      }
    } else {
      const latestRes = await this.database.query<PerformanceRunRow>(
        `SELECT * FROM performance_test_runs
         WHERE repository_id = $1 AND organization_id = $2 AND tool = $3
         ORDER BY created_at DESC
         LIMIT 1`,
        [repo.id, repo.organization_id, input.tool],
      );
      baselineRow = latestRes.rows[0];
    }

    const thresholds = this.resolveThresholds(input.thresholds);
    const comparison =
      baselineRow && baselineRow.metrics
        ? comparePerformanceMetrics(
            baselineRow.id,
            baselineRow.metrics,
            metrics,
            thresholds,
          )
        : null;

    const report = buildPerformanceReport(metrics, comparison, thresholds);
    const status: PerformanceRunStatus =
      report.status === 'failed' ? 'failed' : 'completed';

    const insertRes = await this.database.query<PerformanceRunRow>(
      `INSERT INTO performance_test_runs (
        organization_id,
        repository_id,
        triggered_by,
        baseline_run_id,
        tool,
        scenario_name,
        target_url,
        branch,
        commit_sha,
        status,
        environment,
        limits,
        command,
        metrics,
        comparison,
        report,
        started_at,
        finished_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
        $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb,
        NOW(), NOW()
      )
      RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        actorUserId,
        baselineRow?.id ?? null,
        input.tool,
        input.scenarioName,
        targetUrl,
        input.branch || repo.default_branch || 'main',
        input.commitSha ?? null,
        status,
        plan.environment,
        JSON.stringify(plan.limits),
        JSON.stringify(plan.command),
        JSON.stringify(metrics),
        comparison ? JSON.stringify(comparison) : null,
        JSON.stringify(report),
      ],
    );

    const row = insertRes.rows[0];
    if (!row) {
      throw new NotFoundException('Unable to persist performance test run');
    }
    return toResponse(row);
  }

  async listPerformanceRuns(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<PerformanceRunListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<PerformanceRunRow>(
      `SELECT * FROM performance_test_runs
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      runs: res.rows.map(toResponse),
    };
  }

  async getPerformanceRun(
    actorUserId: string,
    rawRunId: string,
  ): Promise<PerformanceRunResponse> {
    const runId = assertValidOrganizationId(rawRunId);
    const res = await this.database.query<PerformanceRunRow>(
      `SELECT * FROM performance_test_runs WHERE id = $1 LIMIT 1`,
      [runId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Performance run not found');
    }
    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      row.organization_id,
    );
    return toResponse(row);
  }

  private resolveThresholds(
    custom?: Partial<PerformanceThresholds>,
  ): PerformanceThresholds {
    return {
      p95LatencyMs:
        custom?.p95LatencyMs ?? DEFAULT_PERFORMANCE_THRESHOLDS.p95LatencyMs,
      errorRatePercent:
        custom?.errorRatePercent ??
        DEFAULT_PERFORMANCE_THRESHOLDS.errorRatePercent,
      regressionPercent:
        custom?.regressionPercent ??
        DEFAULT_PERFORMANCE_THRESHOLDS.regressionPercent,
    };
  }

  private buildComparisonResponse(
    baselineRow: PerformanceRunRow,
    candidateRow: PerformanceRunRow,
    customThresholds?: Partial<PerformanceThresholds>,
  ): PerformanceComparisonReportResponse {
    const baselineRun = toResponse(baselineRow);
    const candidateRun = toResponse(candidateRow);
    const thresholds = this.resolveThresholds(customThresholds);
    const comparison = comparePerformanceMetrics(
      baselineRun.id,
      baselineRun.metrics,
      candidateRun.metrics,
      thresholds,
      candidateRun.id,
    );
    const report = buildPerformanceReport(
      candidateRun.metrics,
      comparison,
      thresholds,
    );
    return {
      repositoryId: candidateRun.repositoryId,
      baselineRun,
      candidateRun,
      comparison,
      report,
    };
  }

  async comparePerformanceRuns(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<PerformanceComparisonReportResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const parsed = comparePerformanceRunsSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid performance comparison payload',
        errors: details,
      });
    }

    const { baselineRunId, candidateRunId, thresholds } = parsed.data;
    const baseRes = await this.database.query<PerformanceRunRow>(
      `SELECT * FROM performance_test_runs
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [baselineRunId, repo.id, repo.organization_id],
    );
    const baselineRow = baseRes.rows[0];
    if (!baselineRow) {
      throw new NotFoundException('Baseline performance run not found');
    }

    const candRes = await this.database.query<PerformanceRunRow>(
      `SELECT * FROM performance_test_runs
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [candidateRunId, repo.id, repo.organization_id],
    );
    const candidateRow = candRes.rows[0];
    if (!candidateRow) {
      throw new NotFoundException('Candidate performance run not found');
    }

    return this.buildComparisonResponse(baselineRow, candidateRow, thresholds);
  }

  async comparePerformanceRunToBaseline(
    actorUserId: string,
    rawCandidateRunId: string,
    rawBaselineRunId?: string,
    rawThresholds?: {
      p95LatencyMs?: string;
      errorRatePercent?: string;
      regressionPercent?: string;
    },
  ): Promise<PerformanceComparisonReportResponse> {
    const candidateRunId = assertValidOrganizationId(rawCandidateRunId);
    const candRes = await this.database.query<PerformanceRunRow>(
      `SELECT * FROM performance_test_runs WHERE id = $1 LIMIT 1`,
      [candidateRunId],
    );
    const candidateRow = candRes.rows[0];
    if (!candidateRow) {
      throw new NotFoundException('Performance run not found');
    }
    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      candidateRow.organization_id,
    );

    const parsedThresholds = performanceThresholdsQuerySchema.safeParse({
      ...(rawThresholds?.p95LatencyMs !== undefined && rawThresholds.p95LatencyMs !== ''
        ? { p95LatencyMs: rawThresholds.p95LatencyMs }
        : {}),
      ...(rawThresholds?.errorRatePercent !== undefined && rawThresholds.errorRatePercent !== ''
        ? { errorRatePercent: rawThresholds.errorRatePercent }
        : {}),
      ...(rawThresholds?.regressionPercent !== undefined && rawThresholds.regressionPercent !== ''
        ? { regressionPercent: rawThresholds.regressionPercent }
        : {}),
    });
    if (!parsedThresholds.success) {
      const details = parsedThresholds.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid comparison thresholds',
        errors: details,
      });
    }

    let baselineRow: PerformanceRunRow | undefined;
    if (rawBaselineRunId && rawBaselineRunId.trim().length > 0) {
      const baselineRunId = assertValidOrganizationId(rawBaselineRunId.trim());
      const baseRes = await this.database.query<PerformanceRunRow>(
        `SELECT * FROM performance_test_runs
         WHERE id = $1 AND repository_id = $2 AND organization_id = $3
         LIMIT 1`,
        [baselineRunId, candidateRow.repository_id, candidateRow.organization_id],
      );
      baselineRow = baseRes.rows[0];
    } else if (candidateRow.baseline_run_id) {
      const baseRes = await this.database.query<PerformanceRunRow>(
        `SELECT * FROM performance_test_runs
         WHERE id = $1 AND repository_id = $2 AND organization_id = $3
         LIMIT 1`,
        [
          candidateRow.baseline_run_id,
          candidateRow.repository_id,
          candidateRow.organization_id,
        ],
      );
      baselineRow = baseRes.rows[0];
    } else {
      const prevRes = await this.database.query<PerformanceRunRow>(
        `SELECT * FROM performance_test_runs
         WHERE repository_id = $1 AND organization_id = $2 AND id <> $3
         ORDER BY created_at DESC
         LIMIT 1`,
        [candidateRow.repository_id, candidateRow.organization_id, candidateRow.id],
      );
      baselineRow = prevRes.rows[0];
    }

    if (!baselineRow) {
      throw new NotFoundException('Baseline performance run not found');
    }

    return this.buildComparisonResponse(
      baselineRow,
      candidateRow,
      parsedThresholds.data,
    );
  }
}
