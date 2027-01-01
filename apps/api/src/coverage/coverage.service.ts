import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  COVERAGE_ADAPTER_IDS,
  parseCoveragePayload,
  type CoverageAdapterId,
  type ParsedFileCoverage,
} from '../adapters/coverage';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import type { ExecutionSummary } from '../execution/execution.types';
import { OrganizationsService } from '../organizations';
import { computeCoverageMetrics } from './coverage-computation';
import { ingestCoverageSchema } from './coverage.schemas';
import type {
  CoverageComparisonDelta,
  CoverageMetrics,
  CoverageReportResponse,
  ModuleCoverageItem,
  QualityScorecard,
  RepositoryCoverageResponse,
  UncoveredCodeItem,
} from './coverage.types';
import {
  buildCoverageTrends,
  buildQualityScorecard,
  compareCoverageReports,
} from './trends';

interface CoverageReportRow {
  id: string;
  organization_id: string;
  repository_id: string;
  execution_id: string;
  created_by: string | null;
  adapter: string;
  commit_sha: string | null;
  branch: string;
  metrics: CoverageMetrics;
  modules: ModuleCoverageItem[];
  uncovered_code: UncoveredCodeItem[];
  comparison: CoverageComparisonDelta | null;
  scorecard: QualityScorecard;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ExecutionLookupRow {
  id: string;
  organization_id: string;
  repository_id: string;
  branch: string;
  commit_sha: string | null;
  framework: string;
  status: string;
  summary: Partial<ExecutionSummary> | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toAdapterId(value: string): CoverageAdapterId {
  return (COVERAGE_ADAPTER_IDS as readonly string[]).includes(value)
    ? (value as CoverageAdapterId)
    : 'vitest-coverage';
}

function toResponse(row: CoverageReportRow): CoverageReportResponse {
  return {
    id: row.id,
    reportId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    executionId: row.execution_id,
    createdBy: row.created_by,
    adapter: toAdapterId(row.adapter),
    commitSha: row.commit_sha,
    branch: row.branch,
    metrics: row.metrics,
    modules: Array.isArray(row.modules) ? row.modules : [],
    uncoveredCode: Array.isArray(row.uncovered_code) ? row.uncovered_code : [],
    comparison: row.comparison ?? null,
    scorecard: row.scorecard,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

@Injectable()
export class CoverageService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async ingestCoverage(
    actorUserId: string,
    rawExecutionId: string,
    rawBody: unknown,
  ): Promise<CoverageReportResponse> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const execRes = await this.database.query<ExecutionLookupRow>(
      `SELECT id, organization_id, repository_id, branch, commit_sha, framework, status, summary
       FROM test_executions
       WHERE id = $1
       LIMIT 1`,
      [executionId],
    );
    const execution = execRes.rows[0];
    if (!execution) {
      throw new NotFoundException('Execution not found.');
    }

    const { role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      execution.organization_id,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot ingest coverage reports.');
    }

    const parsed = ingestCoverageSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid coverage report payload.',
      );
    }
    const input = parsed.data;

    let adapterId: CoverageAdapterId = input.format ?? 'vitest-coverage';
    let fileCoverages: ParsedFileCoverage[] = [];

    if (input.files && input.files.length > 0) {
      fileCoverages = input.files.map((f) => ({
        filePath: f.filePath,
        linesTotal: f.linesTotal,
        linesCovered: Math.min(f.linesCovered, f.linesTotal),
        uncoveredLines: f.uncoveredLines,
        branchesTotal: f.branchesTotal,
        branchesCovered: Math.min(f.branchesCovered, f.branchesTotal),
        uncoveredBranches: f.uncoveredBranches,
        functionsTotal: f.functionsTotal,
        functionsCovered: Math.min(f.functionsCovered, f.functionsTotal),
        uncoveredFunctions: f.uncoveredFunctions,
      }));
    } else if (input.payload) {
      let result: ReturnType<typeof parseCoveragePayload>;
      try {
        result = parseCoveragePayload(input.payload, input.format ?? input.formatHint);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Invalid coverage report payload.';
        throw new BadRequestException(`Failed to parse coverage payload: ${message}`);
      }
      adapterId = result.adapterId;
      fileCoverages = result.files;
    } else {
      // Look for an existing coverage artifact attached to this execution.
      const artifactRes = await this.database.query<{ content_text: string | null }>(
        `SELECT content_text
         FROM execution_artifacts
         WHERE execution_id = $1 AND artifact_type = 'coverage' AND content_text IS NOT NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [execution.id],
      );
      const artifactContent = artifactRes.rows[0]?.content_text;
      if (!artifactContent) {
        throw new BadRequestException(
          'Provide a coverage payload, structured files array, or attach a coverage artifact to this execution.',
        );
      }
      let result: ReturnType<typeof parseCoveragePayload>;
      try {
        result = parseCoveragePayload(
          artifactContent,
          input.format ?? input.formatHint ?? execution.framework,
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Invalid coverage artifact payload.';
        throw new BadRequestException(`Failed to parse coverage artifact: ${message}`);
      }
      adapterId = result.adapterId;
      fileCoverages = result.files;
    }

    if (fileCoverages.length === 0) {
      throw new BadRequestException(
        'No coverage entries could be parsed from the supplied payload.',
      );
    }

    const computed = computeCoverageMetrics(fileCoverages);
    const commitSha = input.commitSha ?? execution.commit_sha ?? null;
    const branch = input.branch ?? execution.branch ?? 'main';

    const prevRes = await this.database.query<CoverageReportRow>(
      `SELECT * FROM coverage_reports
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [execution.repository_id, execution.organization_id],
    );
    const previous = prevRes.rows[0] ? toResponse(prevRes.rows[0]) : null;
    const comparison = compareCoverageReports(
      { commitSha, metrics: computed.metrics, modules: computed.modules },
      previous,
    );

    const execSummary = execution.summary ?? {};
    const totalTests = Number(execSummary.total ?? 0);
    const passedTests = Number(execSummary.passed ?? 0);
    const testPassRatePercent =
      totalTests > 0
        ? Math.round((passedTests / totalTests) * 1000) / 10
        : execution.status === 'failed'
          ? 0
          : 100;

    // Fetch open issue counts for multi-signal scorecard
    const issueStatsRes = await this.database.query<{
      confirmed_count: string | number;
      high_severity_count: string | number;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE kind = 'confirmed_failure' AND status = 'open') AS confirmed_count,
         COUNT(*) FILTER (WHERE severity IN ('critical', 'high') AND status = 'open') AS high_severity_count
       FROM detected_issues
       WHERE repository_id = $1 AND organization_id = $2`,
      [execution.repository_id, execution.organization_id],
    );
    const openConfirmedFailures = Number(issueStatsRes.rows[0]?.confirmed_count ?? 0);
    const openHighSeverityIssues = Number(issueStatsRes.rows[0]?.high_severity_count ?? 0);

    // Fetch latest E2E pass rate if available
    let e2ePassRatePercent: number | null = null;
    try {
      const e2eRes = await this.database.query<{ summary: { passRatePercent?: number } | null }>(
        `SELECT summary FROM e2e_test_runs
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 1`,
        [execution.repository_id, execution.organization_id],
      );
      const maybeRate = e2eRes.rows[0]?.summary?.passRatePercent;
      if (typeof maybeRate === 'number' && Number.isFinite(maybeRate)) {
        e2ePassRatePercent = maybeRate;
      }
    } catch {
      e2ePassRatePercent = null;
    }

    const scorecard = buildQualityScorecard({
      metrics: computed.metrics,
      testPassRatePercent,
      openConfirmedFailures,
      openHighSeverityIssues,
      e2ePassRatePercent,
    });

    const insertRes = await this.database.query<CoverageReportRow>(
      `INSERT INTO coverage_reports (
        organization_id, repository_id, execution_id, created_by,
        adapter, commit_sha, branch, metrics, modules, uncovered_code,
        comparison, scorecard
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb,
        $11::jsonb, $12::jsonb
      )
      RETURNING *`,
      [
        execution.organization_id,
        execution.repository_id,
        execution.id,
        actorUserId,
        adapterId,
        commitSha,
        branch,
        JSON.stringify(computed.metrics),
        JSON.stringify(computed.modules),
        JSON.stringify(computed.uncoveredCode),
        comparison ? JSON.stringify(comparison) : null,
        JSON.stringify(scorecard),
      ],
    );

    // Update execution summary coveragePercent non-destructively.
    const updatedSummary = {
      ...execSummary,
      coveragePercent: computed.metrics.line.percent,
    };
    await this.database.query(
      `UPDATE test_executions SET summary = $1::jsonb WHERE id = $2`,
      [JSON.stringify(updatedSummary), execution.id],
    );

    return toResponse(insertRes.rows[0]);
  }

  async getRepositoryCoverage(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<RepositoryCoverageResponse> {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{ id: string; organization_id: string }>(
      `SELECT id, organization_id FROM repositories WHERE id = $1 LIMIT 1`,
      [repositoryId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found.');
    }
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, repo.organization_id);

    const res = await this.database.query<CoverageReportRow>(
      `SELECT * FROM coverage_reports
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 30`,
      [repo.id, repo.organization_id],
    );

    const reports = res.rows.map(toResponse);
    const latest = reports[0] ?? null;
    const trends = buildCoverageTrends(reports);

    return {
      repositoryId: repo.id,
      latest,
      trends,
      comparison: latest?.comparison ?? null,
      scorecard: latest?.scorecard ?? null,
      reports,
    };
  }
}
