import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import {
  WorkerOrchestratorService,
  type WorkerJobSummary,
} from '../../execution/orchestrator';
import { OrganizationsService } from '../../organizations';
import {
  listPrChecksQuerySchema,
  publishPrCheckSchema,
  updateOrgGithubSettingsSchema,
} from './github-checks.schemas';
import type {
  GithubCheckConclusion,
  GithubCommitStatusState,
  GithubDeliveryMode,
  GithubDeliveryState,
  OrganizationGithubSettingsResponse,
  PrCheckRunResponse,
  PrCheckRunsListResponse,
  PrExecutionStatus,
} from './github-checks.types';

const DEFAULT_CHECK_NAME = 'TestPilot AI Tests';

interface OrgGithubSettingsRow {
  organization_id: string;
  pr_status_checks_enabled: boolean;
  pr_comments_enabled: boolean;
  check_name: string;
  updated_by: string | null;
  updated_at: Date | string;
}

interface PrCheckRunRow {
  id: string;
  organization_id: string;
  repository_id: string;
  repository_full_name?: string | null;
  worker_job_id: string | null;
  triggered_by: string | null;
  pr_number: number;
  head_sha: string;
  branch: string | null;
  check_name: string;
  execution_status: string;
  conclusion: string;
  commit_status_state: string;
  tests_passed: number;
  tests_failed: number;
  tests_skipped: number;
  tests_total: number;
  duration_ms: number;
  coverage_percent: number | string | null;
  summary: string;
  details_url: string | null;
  github_check_run_id: string | null;
  status_delivery_mode: string;
  status_delivery_state: string;
  status_delivery_error: string | null;
  comment_enabled: boolean;
  comment_posted: boolean;
  github_comment_id: string | null;
  comment_body: string | null;
  comment_delivery_state: string;
  comment_delivery_error: string | null;
  completed_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

export function deriveCheckOutcome(input: {
  executionStatus: PrExecutionStatus;
  testsFailed: number;
}): { conclusion: GithubCheckConclusion; commitStatusState: GithubCommitStatusState } {
  if (input.executionStatus === 'timeout') {
    return { conclusion: 'timed_out', commitStatusState: 'error' };
  }
  if (input.executionStatus === 'cancelled') {
    return { conclusion: 'cancelled', commitStatusState: 'error' };
  }
  if (input.executionStatus === 'queued' || input.executionStatus === 'in_progress') {
    return { conclusion: 'neutral', commitStatusState: 'pending' };
  }
  if (input.executionStatus === 'failed' || input.testsFailed > 0) {
    return { conclusion: 'failure', commitStatusState: 'failure' };
  }
  return { conclusion: 'success', commitStatusState: 'success' };
}

export function formatPrTestSummary(input: {
  checkName: string;
  conclusion: GithubCheckConclusion;
  prNumber: number;
  headSha: string;
  branch: string | null;
  testsPassed: number;
  testsFailed: number;
  testsSkipped: number;
  testsTotal: number;
  durationMs: number;
  coveragePercent: number | null;
  customSummary?: string;
}): { shortSummary: string; markdownComment: string } {
  const shortSha = input.headSha.slice(0, 7);
  const durationSec = (input.durationMs / 1000).toFixed(2);
  const coverageLabel =
    input.coveragePercent !== null ? `${input.coveragePercent.toFixed(1)}%` : 'N/A';

  const shortSummary =
    input.customSummary && input.customSummary.trim().length > 0
      ? input.customSummary.trim()
      : `${input.conclusion.toUpperCase()}: ${input.testsPassed}/${input.testsTotal} passed, ${input.testsFailed} failed, ${input.testsSkipped} skipped (${durationSec}s)`;

  const statusEmoji =
    input.conclusion === 'success'
      ? 'PASSED'
      : input.conclusion === 'failure'
        ? 'FAILED'
        : input.conclusion.toUpperCase();

  const lines = [
    `### ${input.checkName} — **${statusEmoji}**`,
    '',
    `PR #${input.prNumber} · Commit \`${shortSha}\`${input.branch ? ` · Branch \`${input.branch}\`` : ''}`,
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Passed | ${input.testsPassed} |`,
    `| Failed | ${input.testsFailed} |`,
    `| Skipped | ${input.testsSkipped} |`,
    `| Total | ${input.testsTotal} |`,
    `| Duration | ${durationSec}s |`,
    `| Coverage | ${coverageLabel} |`,
    '',
    shortSummary,
  ];

  return {
    shortSummary,
    markdownComment: lines.join('\n'),
  };
}

function buildDeliveryNote(row: {
  status_delivery_mode: string;
  status_delivery_state: string;
  comment_enabled: boolean;
  comment_delivery_state: string;
}): string {
  if (row.status_delivery_state === 'delivered') {
    if (row.comment_delivery_state === 'delivered') {
      return 'GitHub Check, commit status, and PR summary comment delivered via GitHub API.';
    }
    if (!row.comment_enabled) {
      return 'GitHub Check and commit status delivered via GitHub API. PR comments are disabled for this organization.';
    }
    return `GitHub Check and commit status delivered via GitHub API (comment state: ${row.comment_delivery_state}).`;
  }
  if (row.status_delivery_mode === 'recorded') {
    return row.comment_enabled
      ? 'Recorded locally with PR comment payload ready; configure GITHUB_TOKEN to deliver directly to github.com.'
      : 'Recorded locally; configure GITHUB_TOKEN to deliver directly to github.com. PR comments are disabled for this organization.';
  }
  return `Check delivery state: ${row.status_delivery_state} (comment state: ${row.comment_delivery_state}).`;
}

function toCheckRunResponse(
  row: PrCheckRunRow,
  repositoryFullName?: string | null,
): PrCheckRunResponse {
  return {
    id: row.id,
    checkRunId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    repositoryFullName: row.repository_full_name ?? repositoryFullName ?? null,
    workerJobId: row.worker_job_id,
    triggeredBy: row.triggered_by,
    prNumber: Number(row.pr_number),
    headSha: row.head_sha,
    branch: row.branch,
    checkName: row.check_name,
    executionStatus: row.execution_status as PrExecutionStatus,
    conclusion: row.conclusion as GithubCheckConclusion,
    commitStatusState: row.commit_status_state as GithubCommitStatusState,
    testsPassed: Number(row.tests_passed),
    testsFailed: Number(row.tests_failed),
    testsSkipped: Number(row.tests_skipped),
    testsTotal: Number(row.tests_total),
    durationMs: Number(row.duration_ms),
    coveragePercent:
      row.coverage_percent !== null && row.coverage_percent !== undefined
        ? Number(row.coverage_percent)
        : null,
    summary: row.summary,
    detailsUrl: row.details_url,
    githubCheckRunId: row.github_check_run_id,
    statusDeliveryMode: row.status_delivery_mode as GithubDeliveryMode,
    statusDeliveryState: row.status_delivery_state as GithubDeliveryState,
    statusDeliveryError: row.status_delivery_error,
    commentEnabled: Boolean(row.comment_enabled),
    commentPosted: Boolean(row.comment_posted),
    githubCommentId: row.github_comment_id,
    commentBody: row.comment_body,
    commentDeliveryState: row.comment_delivery_state as GithubDeliveryState,
    commentDeliveryError: row.comment_delivery_error,
    deliveryNote: buildDeliveryNote(row),
    completedAt: toIso(row.completed_at) ?? new Date().toISOString(),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

interface GithubDispatchOutcome {
  statusDeliveryMode: GithubDeliveryMode;
  statusDeliveryState: GithubDeliveryState;
  statusDeliveryError: string | null;
  githubCheckRunId: string | null;
  commentPosted: boolean;
  githubCommentId: string | null;
  commentDeliveryState: GithubDeliveryState;
  commentDeliveryError: string | null;
}

@Injectable()
export class GithubChecksService implements OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly organizationsService: OrganizationsService,
    private readonly workerOrchestrator: WorkerOrchestratorService,
  ) {}

  onModuleInit(): void {
    this.workerOrchestrator.registerCompletionHook(async (job) => {
      await this.handleWorkerJobCompleted(job);
    });
  }

  private async loadOrgSettings(organizationId: string): Promise<OrganizationGithubSettingsResponse> {
    const res = await this.database.query<OrgGithubSettingsRow>(
      `SELECT organization_id, pr_status_checks_enabled, pr_comments_enabled,
              check_name, updated_by, updated_at
       FROM organization_github_settings
       WHERE organization_id = $1
       LIMIT 1`,
      [organizationId],
    );
    const row = res.rows[0];
    if (!row) {
      return {
        organizationId,
        prStatusChecksEnabled: true,
        prCommentsEnabled: false,
        checkName: DEFAULT_CHECK_NAME,
        updatedBy: null,
        updatedAt: null,
      };
    }
    return {
      organizationId: row.organization_id,
      prStatusChecksEnabled: Boolean(row.pr_status_checks_enabled),
      prCommentsEnabled: Boolean(row.pr_comments_enabled),
      checkName: row.check_name,
      updatedBy: row.updated_by,
      updatedAt: toIso(row.updated_at),
    };
  }

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      full_name: string;
      default_branch: string;
    }>(
      `SELECT id, organization_id, full_name, default_branch
       FROM repositories
       WHERE id = $1
       LIMIT 1`,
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

  async getOrgGithubSettings(
    actorUserId: string,
    rawOrgId: string,
  ): Promise<OrganizationGithubSettingsResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    return this.loadOrgSettings(organizationId);
  }

  async updateOrgGithubSettings(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<OrganizationGithubSettingsResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
      { requireAdmin: true },
    );

    const parsed = updateOrgGithubSettingsSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid GitHub settings payload',
        errors: details,
      });
    }

    const current = await this.loadOrgSettings(organizationId);
    const nextStatusChecks =
      parsed.data.prStatusChecksEnabled ?? current.prStatusChecksEnabled;
    const nextPrComments = parsed.data.prCommentsEnabled ?? current.prCommentsEnabled;
    const nextCheckName = parsed.data.checkName ?? current.checkName;

    const res = await this.database.query<OrgGithubSettingsRow>(
      `INSERT INTO organization_github_settings (
         organization_id, pr_status_checks_enabled, pr_comments_enabled, check_name, updated_by
       )
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organization_id)
       DO UPDATE SET
         pr_status_checks_enabled = EXCLUDED.pr_status_checks_enabled,
         pr_comments_enabled = EXCLUDED.pr_comments_enabled,
         check_name = EXCLUDED.check_name,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING organization_id, pr_status_checks_enabled, pr_comments_enabled,
                 check_name, updated_by, updated_at`,
      [organizationId, nextStatusChecks, nextPrComments, nextCheckName, actorUserId],
    );

    const row = res.rows[0];
    return {
      organizationId: row.organization_id,
      prStatusChecksEnabled: Boolean(row.pr_status_checks_enabled),
      prCommentsEnabled: Boolean(row.pr_comments_enabled),
      checkName: row.check_name,
      updatedBy: row.updated_by,
      updatedAt: toIso(row.updated_at),
    };
  }

  private async dispatchToGithubApi(params: {
    repoFullName: string;
    prNumber: number;
    headSha: string;
    checkName: string;
    executionStatus: PrExecutionStatus;
    conclusion: GithubCheckConclusion;
    commitStatusState: GithubCommitStatusState;
    shortSummary: string;
    markdownComment: string;
    detailsUrl: string | null;
    prStatusChecksEnabled: boolean;
    prCommentsEnabled: boolean;
  }): Promise<GithubDispatchOutcome> {
    const token = this.config.get('GITHUB_TOKEN', { infer: true });
    const apiBase = (
      this.config.get('GITHUB_API_URL', { infer: true }) ?? 'https://api.github.com'
    ).replace(/\/+$/, '');

    if (!token) {
      return {
        statusDeliveryMode: 'recorded',
        statusDeliveryState: params.prStatusChecksEnabled ? 'recorded_local' : 'disabled',
        statusDeliveryError: null,
        githubCheckRunId: null,
        commentPosted: false,
        githubCommentId: null,
        commentDeliveryState: params.prCommentsEnabled ? 'recorded_local' : 'disabled',
        commentDeliveryError: null,
      };
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'tesypilot-ai',
      'X-GitHub-Api-Version': '2022-11-28',
    };

    let statusDeliveryState: GithubDeliveryState = 'disabled';
    let statusDeliveryError: string | null = null;
    let githubCheckRunId: string | null = null;

    if (params.prStatusChecksEnabled) {
      try {
        const checkStatus =
          params.executionStatus === 'queued' || params.executionStatus === 'in_progress'
            ? 'in_progress'
            : 'completed';

        const checkRunPayload: Record<string, unknown> = {
          name: params.checkName,
          head_sha: params.headSha,
          status: checkStatus,
          output: {
            title: `${params.checkName}: ${params.conclusion}`,
            summary: params.shortSummary,
            text: params.markdownComment,
          },
        };
        if (checkStatus === 'completed') {
          checkRunPayload.conclusion = params.conclusion;
          checkRunPayload.completed_at = new Date().toISOString();
        }
        if (params.detailsUrl) {
          checkRunPayload.details_url = params.detailsUrl;
        }

        const checkRes = await fetch(`${apiBase}/repos/${params.repoFullName}/check-runs`, {
          method: 'POST',
          headers,
          body: JSON.stringify(checkRunPayload),
        });
        if (!checkRes.ok) {
          throw new Error(`Check run API returned HTTP ${checkRes.status}`);
        }
        const checkData = (await checkRes.json()) as { id?: number | string };
        githubCheckRunId = checkData.id !== undefined ? String(checkData.id) : null;

        const statusRes = await fetch(
          `${apiBase}/repos/${params.repoFullName}/statuses/${encodeURIComponent(params.headSha)}`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              state: params.commitStatusState,
              context: params.checkName,
              description: params.shortSummary.slice(0, 140),
              ...(params.detailsUrl ? { target_url: params.detailsUrl } : {}),
            }),
          },
        );
        if (!statusRes.ok) {
          throw new Error(`Commit status API returned HTTP ${statusRes.status}`);
        }
        statusDeliveryState = 'delivered';
      } catch (err) {
        statusDeliveryState = 'failed';
        statusDeliveryError = err instanceof Error ? err.message : String(err);
      }
    }

    let commentPosted = false;
    let githubCommentId: string | null = null;
    let commentDeliveryState: GithubDeliveryState = 'disabled';
    let commentDeliveryError: string | null = null;

    if (params.prCommentsEnabled) {
      try {
        const commentRes = await fetch(
          `${apiBase}/repos/${params.repoFullName}/issues/${params.prNumber}/comments`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ body: params.markdownComment }),
          },
        );
        if (!commentRes.ok) {
          throw new Error(`PR comment API returned HTTP ${commentRes.status}`);
        }
        const commentData = (await commentRes.json()) as { id?: number | string };
        githubCommentId = commentData.id !== undefined ? String(commentData.id) : null;
        commentPosted = true;
        commentDeliveryState = 'delivered';
      } catch (err) {
        commentDeliveryState = 'failed';
        commentDeliveryError = err instanceof Error ? err.message : String(err);
      }
    }

    return {
      statusDeliveryMode: 'github_api',
      statusDeliveryState,
      statusDeliveryError,
      githubCheckRunId,
      commentPosted,
      githubCommentId,
      commentDeliveryState,
      commentDeliveryError,
    };
  }

  private async persistAndDispatchCheck(params: {
    repo: { id: string; organization_id: string; full_name: string };
    actorUserId: string | null;
    input: {
      prNumber: number;
      headSha: string;
      branch?: string;
      workerJobId?: string;
      checkName?: string;
      executionStatus: PrExecutionStatus;
      testsPassed: number;
      testsFailed: number;
      testsSkipped: number;
      durationMs: number;
      coveragePercent?: number;
      summary?: string;
      detailsUrl?: string;
    };
  }): Promise<PrCheckRunResponse> {
    const settings = await this.loadOrgSettings(params.repo.organization_id);
    const checkName = params.input.checkName ?? settings.checkName;
    const testsTotal =
      params.input.testsPassed + params.input.testsFailed + params.input.testsSkipped;
    const { conclusion, commitStatusState } = deriveCheckOutcome({
      executionStatus: params.input.executionStatus,
      testsFailed: params.input.testsFailed,
    });
    const coveragePercent =
      params.input.coveragePercent !== undefined ? params.input.coveragePercent : null;

    const { shortSummary, markdownComment } = formatPrTestSummary({
      checkName,
      conclusion,
      prNumber: params.input.prNumber,
      headSha: params.input.headSha,
      branch: params.input.branch ?? null,
      testsPassed: params.input.testsPassed,
      testsFailed: params.input.testsFailed,
      testsSkipped: params.input.testsSkipped,
      testsTotal,
      durationMs: params.input.durationMs,
      coveragePercent,
      customSummary: params.input.summary,
    });

    const outcome = await this.dispatchToGithubApi({
      repoFullName: params.repo.full_name,
      prNumber: params.input.prNumber,
      headSha: params.input.headSha,
      checkName,
      executionStatus: params.input.executionStatus,
      conclusion,
      commitStatusState,
      shortSummary,
      markdownComment,
      detailsUrl: params.input.detailsUrl ?? null,
      prStatusChecksEnabled: settings.prStatusChecksEnabled,
      prCommentsEnabled: settings.prCommentsEnabled,
    });

    const insertRes = await this.database.query<PrCheckRunRow>(
      `INSERT INTO pr_check_runs (
         organization_id, repository_id, worker_job_id, triggered_by,
         pr_number, head_sha, branch, check_name,
         execution_status, conclusion, commit_status_state,
         tests_passed, tests_failed, tests_skipped, tests_total,
         duration_ms, coverage_percent, summary, details_url,
         github_check_run_id, status_delivery_mode, status_delivery_state, status_delivery_error,
         comment_enabled, comment_posted, github_comment_id, comment_body,
         comment_delivery_state, comment_delivery_error, completed_at
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10, $11,
         $12, $13, $14, $15,
         $16, $17, $18, $19,
         $20, $21, $22, $23,
         $24, $25, $26, $27,
         $28, $29, NOW()
       )
       RETURNING *`,
      [
        params.repo.organization_id,
        params.repo.id,
        params.input.workerJobId ?? null,
        params.actorUserId,
        params.input.prNumber,
        params.input.headSha,
        params.input.branch ?? null,
        checkName,
        params.input.executionStatus,
        conclusion,
        commitStatusState,
        params.input.testsPassed,
        params.input.testsFailed,
        params.input.testsSkipped,
        testsTotal,
        params.input.durationMs,
        coveragePercent,
        shortSummary,
        params.input.detailsUrl ?? null,
        outcome.githubCheckRunId,
        outcome.statusDeliveryMode,
        outcome.statusDeliveryState,
        outcome.statusDeliveryError,
        settings.prCommentsEnabled,
        outcome.commentPosted,
        outcome.githubCommentId,
        settings.prCommentsEnabled ? markdownComment : null,
        outcome.commentDeliveryState,
        outcome.commentDeliveryError,
      ],
    );

    return toCheckRunResponse(insertRes.rows[0], params.repo.full_name);
  }

  async publishPrCheck(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown,
  ): Promise<PrCheckRunResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot publish PR check updates');
    }

    const parsed = publishPrCheckSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid PR check update payload',
        errors: details,
      });
    }

    return this.persistAndDispatchCheck({
      repo,
      actorUserId,
      input: parsed.data,
    });
  }

  async publishSystemPrCheck(params: {
    repositoryId: string;
    organizationId: string;
    repoFullName: string;
    actorUserId: string | null;
    prNumber: number;
    headSha: string;
    branch?: string;
    workerJobId?: string;
    checkName?: string;
    executionStatus: PrExecutionStatus;
    testsPassed: number;
    testsFailed: number;
    testsSkipped: number;
    durationMs: number;
    coveragePercent?: number;
    summary?: string;
    detailsUrl?: string;
  }): Promise<PrCheckRunResponse> {
    return this.persistAndDispatchCheck({
      repo: {
        id: params.repositoryId,
        organization_id: params.organizationId,
        full_name: params.repoFullName,
      },
      actorUserId: params.actorUserId,
      input: {
        prNumber: params.prNumber,
        headSha: params.headSha,
        branch: params.branch,
        workerJobId: params.workerJobId,
        checkName: params.checkName,
        executionStatus: params.executionStatus,
        testsPassed: params.testsPassed,
        testsFailed: params.testsFailed,
        testsSkipped: params.testsSkipped,
        durationMs: params.durationMs,
        coveragePercent: params.coveragePercent,
        summary: params.summary,
        detailsUrl: params.detailsUrl,
      },
    });
  }

  async listPrChecks(
    actorUserId: string,
    rawRepositoryId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<PrCheckRunsListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const parsed = listPrChecksQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid PR checks query',
      });
    }

    const params: unknown[] = [repo.id, repo.organization_id];
    const conditions = ['repository_id = $1', 'organization_id = $2'];
    if (parsed.data.prNumber !== undefined) {
      params.push(parsed.data.prNumber);
      conditions.push(`pr_number = $${params.length}`);
    }
    params.push(parsed.data.limit);

    const [settings, res] = await Promise.all([
      this.loadOrgSettings(repo.organization_id),
      this.database.query<PrCheckRunRow>(
        `SELECT *
         FROM pr_check_runs
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT $${params.length}`,
        params,
      ),
    ]);

    return {
      repositoryId: repo.id,
      fullName: repo.full_name,
      prCommentsEnabled: settings.prCommentsEnabled,
      prStatusChecksEnabled: settings.prStatusChecksEnabled,
      checkRuns: res.rows.map((row) => toCheckRunResponse(row, repo.full_name)),
    };
  }

  async getPrCheck(
    actorUserId: string,
    rawRepositoryId: string,
    rawCheckId: string,
  ): Promise<PrCheckRunResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const checkId = assertValidOrganizationId(rawCheckId);

    const res = await this.database.query<PrCheckRunRow>(
      `SELECT *
       FROM pr_check_runs
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [checkId, repo.id, repo.organization_id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('PR check run not found');
    }
    return toCheckRunResponse(row, repo.full_name);
  }

  async handleWorkerJobCompleted(job: WorkerJobSummary): Promise<PrCheckRunResponse | null> {
    const payload = job.payload ?? {};
    const repositoryId =
      typeof payload.repositoryId === 'string' ? payload.repositoryId.trim() : '';
    const rawPrNumber = payload.prNumber;
    const prNumber =
      typeof rawPrNumber === 'number'
        ? rawPrNumber
        : typeof rawPrNumber === 'string'
          ? Number.parseInt(rawPrNumber, 10)
          : NaN;
    const headSha = typeof payload.headSha === 'string' ? payload.headSha.trim() : '';

    if (!repositoryId || !Number.isInteger(prNumber) || prNumber < 1 || headSha.length < 7) {
      return null;
    }

    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      full_name: string;
    }>(
      `SELECT id, organization_id, full_name
       FROM repositories
       WHERE id = $1 AND organization_id = $2
       LIMIT 1`,
      [repositoryId, job.organizationId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      return null;
    }

    const result = job.result ?? {};
    const testsPassed = Number(result.testsPassed ?? result.passed ?? 0);
    const testsFailed = Number(
      result.testsFailed ?? result.failed ?? (job.status === 'failed' ? 1 : 0),
    );
    const testsSkipped = Number(result.testsSkipped ?? result.skipped ?? 0);
    const durationMs = Number(result.durationMs ?? 0);
    const coverageRaw = result.coveragePercent ?? result.coverage;
    const coveragePercent =
      coverageRaw !== undefined && coverageRaw !== null && Number.isFinite(Number(coverageRaw))
        ? Number(coverageRaw)
        : undefined;

    return this.persistAndDispatchCheck({
      repo,
      actorUserId: job.createdBy,
      input: {
        prNumber,
        headSha,
        branch: typeof payload.branch === 'string' ? payload.branch : undefined,
        workerJobId: job.jobId,
        executionStatus: job.status === 'running' ? 'in_progress' : job.status,
        testsPassed: Number.isFinite(testsPassed) && testsPassed >= 0 ? Math.floor(testsPassed) : 0,
        testsFailed: Number.isFinite(testsFailed) && testsFailed >= 0 ? Math.floor(testsFailed) : 0,
        testsSkipped:
          Number.isFinite(testsSkipped) && testsSkipped >= 0 ? Math.floor(testsSkipped) : 0,
        durationMs: Number.isFinite(durationMs) && durationMs >= 0 ? Math.floor(durationMs) : 0,
        coveragePercent,
        summary:
          typeof result.summary === 'string'
            ? result.summary
            : job.error ?? undefined,
      },
    });
  }
}
