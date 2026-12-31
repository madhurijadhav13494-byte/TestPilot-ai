import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import type {
  ExecutionStackTrace,
  ExecutionStatus,
  ExecutionSummary,
  ExecutionTestCaseResult,
} from '../execution/execution.types';
import { OrganizationsService } from '../organizations';
import { buildExecutionReportCsv, buildExecutionReportJson } from './exports';
import { mapNotificationRow, NotificationsService } from './notifications';
import { buildExecutionReportPdf } from './pdf';
import {
  executionReportQuerySchema,
  generateWeeklyReportSchema,
  listNotificationsQuerySchema,
  searchExecutionHistoryQuerySchema,
  triggerPrSummarySchema,
  updateNotificationSettingsSchema,
  updatePersonalSubscriptionSchema,
} from './reports.schemas';
import type {
  ExecutionHistorySearchItem,
  ExecutionHistorySearchResponse,
  ExecutionReportData,
  ExecutionReportDownload,
  NotificationListResponse,
  OrganizationNotificationSettingsResponse,
  TriggerPrSummaryResponse,
  WeeklyQualityMetrics,
  WeeklyQualityReportListResponse,
  WeeklyQualityReportResponse,
  WeeklyQualityReportSingleResponse,
  WeeklyTopFailingRepository,
} from './reports.types';
import { buildWeeklyQualitySummary, getDefaultWeeklyPeriod } from './weekly';

interface ExecutionWithContextRow {
  id: string;
  organization_id: string;
  organization_name: string;
  repository_id: string;
  repository_full_name: string;
  worker_id: string | null;
  branch: string;
  commit_sha: string | null;
  pr_number: number | null;
  language: string;
  framework: string;
  environment: string;
  status: string;
  test_targets: string[] | null;
  command: string[] | null;
  exit_code: number | null;
  summary: Partial<ExecutionSummary> | null;
  test_results: ExecutionTestCaseResult[] | null;
  logs: string[] | null;
  stack_traces: ExecutionStackTrace[] | null;
  error: string | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
}

interface ArtifactRow {
  id: string;
  name: string;
  artifact_type: string;
  mime_type: string;
  size_bytes: number;
  created_at: Date | string;
}

interface IssueRow {
  id: string;
  title: string;
  category: string;
  kind: string;
  severity: string;
  status: string;
  file_path: string;
  line_start: number | null;
  remediation: string;
  confidence: string | number;
  created_at: Date | string;
}

interface HistoryRow {
  id: string;
  event_type: string;
  status: string;
  actor_type: string;
  actor_id: string | null;
  message: string;
  created_at: Date | string;
}

interface HistorySearchRow {
  id: string;
  organization_id: string;
  repository_id: string;
  repository_full_name: string;
  branch: string;
  commit_sha: string | null;
  pr_number: number | null;
  language: string;
  framework: string;
  environment: string;
  status: string;
  summary: Partial<ExecutionSummary> | null;
  error: string | null;
  worker_id: string | null;
  exit_code: number | null;
  issues_count: string | number;
  critical_issues_count: string | number;
  artifacts_count: string | number;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
}

interface OrgNotificationSettingsRow {
  organization_id: string;
  email_on_failed_tests: boolean;
  email_on_critical_issues: boolean;
  pr_summaries_enabled: boolean;
  weekly_report_enabled: boolean;
  weekly_report_day: number;
  updated_by: string | null;
  updated_at: Date | string;
}

interface PersonalSubscriptionRow {
  email_on_failed_tests: boolean;
  email_on_critical_issues: boolean;
  weekly_report: boolean;
}

interface WeeklyReportRow {
  id: string;
  organization_id: string;
  period_start: Date | string;
  period_end: Date | string;
  status: string;
  metrics: WeeklyQualityMetrics;
  summary_text: string;
  generated_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function normalizeSummary(raw: Partial<ExecutionSummary> | null): ExecutionSummary {
  const s = raw ?? {};
  return {
    total: Number(s.total ?? 0),
    passed: Number(s.passed ?? 0),
    failed: Number(s.failed ?? 0),
    skipped: Number(s.skipped ?? 0),
    durationMs: Number(s.durationMs ?? 0),
    coveragePercent: typeof s.coveragePercent === 'number' ? s.coveragePercent : null,
  };
}

function readPct(obj: Record<string, unknown> | null, key: string): number | null {
  if (!obj) return null;
  const val = obj[key];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}

function mapWeeklyReportRow(row: WeeklyReportRow): WeeklyQualityReportResponse {
  return {
    id: row.id,
    reportId: row.id,
    organizationId: row.organization_id,
    periodStart: toIso(row.period_start) ?? new Date().toISOString(),
    periodEnd: toIso(row.period_end) ?? new Date().toISOString(),
    status: row.status === 'failed' ? 'failed' : 'generated',
    metrics: row.metrics,
    summaryText: row.summary_text,
    generatedBy: row.generated_by,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

function sanitizeFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 64) || 'report';
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async generateExecutionReport(
    actorUserId: string,
    rawExecutionId: string,
    rawFormat?: string,
  ): Promise<ExecutionReportDownload> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const parsedFormat = executionReportQuerySchema.safeParse({
      format: rawFormat ?? 'pdf',
    });
    if (!parsedFormat.success) {
      throw new BadRequestException({
        message: 'Invalid report format. Expected pdf, json, or csv.',
      });
    }
    const format = parsedFormat.data.format;

    const execRes = await this.database.query<ExecutionWithContextRow>(
      `SELECT
         te.id, te.organization_id, o.name AS organization_name,
         te.repository_id, r.full_name AS repository_full_name,
         te.worker_id, te.branch, te.commit_sha, te.pr_number,
         te.language, te.framework, te.environment, te.status,
         te.test_targets, te.command, te.exit_code,
         te.summary, te.test_results, te.logs, te.stack_traces,
         te.error, te.started_at, te.finished_at, te.created_at
       FROM test_executions te
       INNER JOIN organizations o ON o.id = te.organization_id
       INNER JOIN repositories r ON r.id = te.repository_id
       WHERE te.id = $1
       LIMIT 1`,
      [executionId],
    );
    const row = execRes.rows[0];
    if (!row) {
      throw new NotFoundException('Test execution not found');
    }

    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      row.organization_id,
    );

    const [artifactsRes, issuesRes, historyRes] = await Promise.all([
      this.database.query<ArtifactRow>(
        `SELECT id, name, artifact_type, mime_type, size_bytes, created_at
         FROM execution_artifacts
         WHERE execution_id = $1 AND organization_id = $2
         ORDER BY created_at ASC`,
        [row.id, row.organization_id],
      ),
      this.database.query<IssueRow>(
        `SELECT id, title, category, kind, severity, status, file_path, line_start, remediation, confidence, created_at
         FROM detected_issues
         WHERE execution_id = $1 AND organization_id = $2
         ORDER BY created_at DESC`,
        [row.id, row.organization_id],
      ),
      this.database.query<HistoryRow>(
        `SELECT id, event_type, status, actor_type, actor_id, message, created_at
         FROM execution_history
         WHERE execution_id = $1 AND organization_id = $2
         ORDER BY created_at ASC`,
        [row.id, row.organization_id],
      ),
    ]);

    const data: ExecutionReportData = {
      generatedAt: new Date().toISOString(),
      execution: {
        id: row.id,
        organizationId: row.organization_id,
        organizationName: row.organization_name,
        repositoryId: row.repository_id,
        repositoryFullName: row.repository_full_name,
        branch: row.branch,
        commitSha: row.commit_sha,
        prNumber: row.pr_number,
        language: row.language,
        framework: row.framework,
        environment: row.environment,
        status: row.status as ExecutionStatus,
        workerId: row.worker_id,
        exitCode: typeof row.exit_code === 'number' ? row.exit_code : null,
        error: row.error,
        startedAt: toIso(row.started_at),
        finishedAt: toIso(row.finished_at),
        createdAt: toIso(row.created_at) ?? new Date().toISOString(),
        summary: normalizeSummary(row.summary),
        testTargets: Array.isArray(row.test_targets) ? row.test_targets : [],
        command: Array.isArray(row.command) ? row.command : [],
      },
      testResults: Array.isArray(row.test_results) ? row.test_results : [],
      stackTraces: Array.isArray(row.stack_traces) ? row.stack_traces : [],
      logs: Array.isArray(row.logs) ? row.logs : [],
      artifacts: artifactsRes.rows.map((a) => ({
        id: a.id,
        name: a.name,
        artifactType: a.artifact_type,
        mimeType: a.mime_type,
        sizeBytes: Number(a.size_bytes),
        createdAt: toIso(a.created_at) ?? new Date().toISOString(),
      })),
      issues: issuesRes.rows.map((i) => ({
        id: i.id,
        title: i.title,
        category: i.category,
        kind: i.kind,
        severity: i.severity,
        status: i.status,
        filePath: i.file_path,
        lineStart: i.line_start,
        remediation: i.remediation,
        confidence: Number(i.confidence),
        createdAt: toIso(i.created_at) ?? new Date().toISOString(),
      })),
      history: historyRes.rows.map((h) => ({
        id: h.id,
        eventType: h.event_type,
        status: h.status,
        actorType: h.actor_type,
        actorId: h.actor_id,
        message: h.message,
        createdAt: toIso(h.created_at) ?? new Date().toISOString(),
      })),
    };

    const baseName = `tesypilot-execution-${sanitizeFilenamePart(row.id.slice(0, 8))}`;
    if (format === 'json') {
      return {
        format: 'json',
        filename: `${baseName}.json`,
        contentType: 'application/json; charset=utf-8',
        buffer: buildExecutionReportJson(data),
      };
    }
    if (format === 'csv') {
      return {
        format: 'csv',
        filename: `${baseName}.csv`,
        contentType: 'text/csv; charset=utf-8',
        buffer: buildExecutionReportCsv(data),
      };
    }
    return {
      format: 'pdf',
      filename: `${baseName}.pdf`,
      contentType: 'application/pdf',
      buffer: buildExecutionReportPdf(data),
    };
  }

  async searchExecutionHistory(
    actorUserId: string,
    rawOrgId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<ExecutionHistorySearchResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const parsed = searchExecutionHistoryQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid execution history query',
      });
    }
    const filters = parsed.data;

    const conditions: string[] = ['te.organization_id = $1'];
    const params: unknown[] = [organizationId];

    if (filters.repositoryId) {
      params.push(filters.repositoryId);
      conditions.push(`te.repository_id = $${params.length}`);
    }
    if (filters.branch) {
      params.push(filters.branch);
      conditions.push(`te.branch = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`te.status = $${params.length}`);
    }
    if (filters.framework) {
      params.push(filters.framework.toLowerCase());
      conditions.push(`LOWER(te.framework) = $${params.length}`);
    }
    if (filters.language) {
      params.push(filters.language.toLowerCase());
      conditions.push(`LOWER(te.language) = $${params.length}`);
    }
    if (filters.prNumber !== undefined) {
      params.push(filters.prNumber);
      conditions.push(`te.pr_number = $${params.length}`);
    }
    if (filters.fromDate) {
      const from = new Date(filters.fromDate);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException('fromDate must be a valid date');
      }
      params.push(from.toISOString());
      conditions.push(`te.created_at >= $${params.length}::timestamptz`);
    }
    if (filters.toDate) {
      const to = new Date(filters.toDate);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException('toDate must be a valid date');
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)) {
        to.setUTCHours(23, 59, 59, 999);
      }
      params.push(to.toISOString());
      conditions.push(`te.created_at <= $${params.length}::timestamptz`);
    }
    if (filters.q) {
      params.push(`%${filters.q.toLowerCase()}%`);
      const idx = params.length;
      conditions.push(
        `(LOWER(r.full_name) LIKE $${idx}
          OR LOWER(te.branch) LIKE $${idx}
          OR LOWER(COALESCE(te.commit_sha, '')) LIKE $${idx}
          OR LOWER(te.framework) LIKE $${idx}
          OR LOWER(te.language) LIKE $${idx}
          OR LOWER(COALESCE(te.error, '')) LIKE $${idx}
          OR LOWER(COALESCE(te.worker_id, '')) LIKE $${idx}
          OR LOWER(te.test_targets::text) LIKE $${idx}
          OR LOWER(te.test_results::text) LIKE $${idx}
          OR LOWER(te.id::text) LIKE $${idx})`,
      );
    }

    const whereClause = conditions.join(' AND ');
    const countRes = await this.database.query<{ total: string | number }>(
      `SELECT COUNT(*)::int AS total
       FROM test_executions te
       INNER JOIN repositories r ON r.id = te.repository_id
       WHERE ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const dataParams = [...params, filters.limit, filters.offset];
    const rowsRes = await this.database.query<HistorySearchRow>(
      `SELECT
         te.id, te.organization_id, te.repository_id,
         r.full_name AS repository_full_name,
         te.branch, te.commit_sha, te.pr_number,
         te.language, te.framework, te.environment,
         te.status, te.summary, te.error, te.worker_id, te.exit_code,
         te.started_at, te.finished_at, te.created_at,
         COALESCE((SELECT COUNT(*) FROM detected_issues di WHERE di.execution_id = te.id AND di.organization_id = te.organization_id), 0)::int AS issues_count,
         COALESCE((SELECT COUNT(*) FROM detected_issues di WHERE di.execution_id = te.id AND di.organization_id = te.organization_id AND di.severity = 'critical'), 0)::int AS critical_issues_count,
         COALESCE((SELECT COUNT(*) FROM execution_artifacts ea WHERE ea.execution_id = te.id AND ea.organization_id = te.organization_id), 0)::int AS artifacts_count
       FROM test_executions te
       INNER JOIN repositories r ON r.id = te.repository_id
       WHERE ${whereClause}
       ORDER BY te.created_at DESC
       LIMIT $${params.length + 1}
       OFFSET $${params.length + 2}`,
      dataParams,
    );

    const executions: ExecutionHistorySearchItem[] = rowsRes.rows.map((row) => ({
      id: row.id,
      executionId: row.id,
      organizationId: row.organization_id,
      repositoryId: row.repository_id,
      repositoryFullName: row.repository_full_name,
      branch: row.branch,
      commitSha: row.commit_sha,
      prNumber: row.pr_number,
      language: row.language,
      framework: row.framework,
      environment: row.environment,
      status: row.status as ExecutionStatus,
      summary: normalizeSummary(row.summary),
      error: row.error,
      workerId: row.worker_id,
      exitCode: typeof row.exit_code === 'number' ? row.exit_code : null,
      issuesCount: Number(row.issues_count ?? 0),
      criticalIssuesCount: Number(row.critical_issues_count ?? 0),
      artifactsCount: Number(row.artifacts_count ?? 0),
      startedAt: toIso(row.started_at),
      finishedAt: toIso(row.finished_at),
      createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    }));

    return {
      organizationId,
      total,
      limit: filters.limit,
      offset: filters.offset,
      filters: {
        q: filters.q ?? null,
        repositoryId: filters.repositoryId ?? null,
        branch: filters.branch ?? null,
        status: filters.status ?? null,
        framework: filters.framework ?? null,
        language: filters.language ?? null,
        prNumber: filters.prNumber ?? null,
        fromDate: filters.fromDate ?? null,
        toDate: filters.toDate ?? null,
      },
      executions,
    };
  }

  async getNotificationSettings(
    actorUserId: string,
    rawOrgId: string,
  ): Promise<OrganizationNotificationSettingsResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const [orgRes, subRes] = await Promise.all([
      this.database.query<OrgNotificationSettingsRow>(
        `SELECT * FROM organization_notification_settings WHERE organization_id = $1 LIMIT 1`,
        [organizationId],
      ),
      this.database.query<PersonalSubscriptionRow>(
        `SELECT email_on_failed_tests, email_on_critical_issues, weekly_report
         FROM notification_subscriptions
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1`,
        [organizationId, actorUserId],
      ),
    ]);

    const row = orgRes.rows[0];
    const sub = subRes.rows[0];

    return {
      organizationId,
      emailOnFailedTests: row ? Boolean(row.email_on_failed_tests) : true,
      emailOnCriticalIssues: row ? Boolean(row.email_on_critical_issues) : true,
      prSummaries: row ? Boolean(row.pr_summaries_enabled) : true,
      weeklyReport: row ? Boolean(row.weekly_report_enabled) : true,
      weeklyReportDay: row ? Number(row.weekly_report_day) : 1,
      updatedBy: row?.updated_by ?? null,
      updatedAt: row ? toIso(row.updated_at) : null,
      personalSubscription: {
        emailOnFailedTests: sub ? Boolean(sub.email_on_failed_tests) : true,
        emailOnCriticalIssues: sub ? Boolean(sub.email_on_critical_issues) : true,
        weeklyReport: sub ? Boolean(sub.weekly_report) : true,
        isCustom: Boolean(sub),
      },
    };
  }

  async updateNotificationSettings(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<OrganizationNotificationSettingsResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      organizationId,
    );
    if (membership.role !== 'admin') {
      throw new ForbiddenException(
        'Only organization admins can update notification settings',
      );
    }

    const parsed = updateNotificationSettingsSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid notification settings payload',
      });
    }

    const current = await this.getNotificationSettings(actorUserId, organizationId);
    const input = parsed.data;

    await this.database.query(
      `INSERT INTO organization_notification_settings (
         organization_id, email_on_failed_tests, email_on_critical_issues,
         pr_summaries_enabled, weekly_report_enabled, weekly_report_day, updated_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (organization_id)
       DO UPDATE SET
         email_on_failed_tests = EXCLUDED.email_on_failed_tests,
         email_on_critical_issues = EXCLUDED.email_on_critical_issues,
         pr_summaries_enabled = EXCLUDED.pr_summaries_enabled,
         weekly_report_enabled = EXCLUDED.weekly_report_enabled,
         weekly_report_day = EXCLUDED.weekly_report_day,
         updated_by = EXCLUDED.updated_by`,
      [
        organizationId,
        input.emailOnFailedTests ?? current.emailOnFailedTests,
        input.emailOnCriticalIssues ?? current.emailOnCriticalIssues,
        input.prSummaries ?? current.prSummaries,
        input.weeklyReport ?? current.weeklyReport,
        input.weeklyReportDay ?? current.weeklyReportDay,
        actorUserId,
      ],
    );

    return this.getNotificationSettings(actorUserId, organizationId);
  }

  async updateMySubscription(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<OrganizationNotificationSettingsResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const parsed = updatePersonalSubscriptionSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid subscription preferences payload',
      });
    }

    const current = await this.getNotificationSettings(actorUserId, organizationId);
    const input = parsed.data;

    await this.database.query(
      `INSERT INTO notification_subscriptions (
         organization_id, user_id, email_on_failed_tests, email_on_critical_issues, weekly_report
       )
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organization_id, user_id)
       DO UPDATE SET
         email_on_failed_tests = EXCLUDED.email_on_failed_tests,
         email_on_critical_issues = EXCLUDED.email_on_critical_issues,
         weekly_report = EXCLUDED.weekly_report`,
      [
        organizationId,
        actorUserId,
        input.emailOnFailedTests ?? current.personalSubscription.emailOnFailedTests,
        input.emailOnCriticalIssues ?? current.personalSubscription.emailOnCriticalIssues,
        input.weeklyReport ?? current.personalSubscription.weeklyReport,
      ],
    );

    return this.getNotificationSettings(actorUserId, organizationId);
  }

  async listNotifications(
    actorUserId: string,
    rawOrgId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<NotificationListResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const parsed = listNotificationsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid notification filter query',
      });
    }

    const conditions: string[] = ['organization_id = $1'];
    const params: unknown[] = [organizationId];
    if (parsed.data.eventType) {
      params.push(parsed.data.eventType);
      conditions.push(`event_type = $${params.length}`);
    }
    params.push(parsed.data.limit);

    const res = await this.database.query<{
      id: string;
      organization_id: string;
      repository_id: string | null;
      execution_id: string | null;
      issue_id: string | null;
      event_type: string;
      channel: string;
      recipient_user_id: string | null;
      recipient_email: string | null;
      subject: string;
      body: string;
      delivery_mode: string;
      delivery_state: string;
      error: string | null;
      metadata: Record<string, unknown> | null;
      created_at: Date | string;
    }>(
      `SELECT *
       FROM notifications_log
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params,
    );

    return {
      organizationId,
      total: res.rows.length,
      notifications: res.rows.map(mapNotificationRow),
    };
  }

  async triggerPrSummary(
    actorUserId: string,
    rawExecutionId: string,
    rawInput: unknown = {},
  ): Promise<TriggerPrSummaryResponse> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const parsed = triggerPrSummarySchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid PR summary payload',
      });
    }

    const execRes = await this.database.query<{
      id: string;
      organization_id: string;
      repository_id: string;
      branch: string;
      commit_sha: string | null;
      pr_number: number | null;
      status: string;
      summary: Partial<ExecutionSummary> | null;
    }>(
      `SELECT id, organization_id, repository_id, branch, commit_sha, pr_number, status, summary
       FROM test_executions
       WHERE id = $1
       LIMIT 1`,
      [executionId],
    );
    const execution = execRes.rows[0];
    if (!execution) {
      throw new NotFoundException('Test execution not found');
    }

    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      execution.organization_id,
    );
    if (membership.role === 'viewer') {
      throw new ForbiddenException('Viewers cannot post PR summaries');
    }

    const prNumber = parsed.data.prNumber ?? execution.pr_number;
    if (!prNumber) {
      throw new BadRequestException(
        'Execution is not linked to a PR; provide prNumber in request body.',
      );
    }

    const summary = normalizeSummary(execution.summary);
    const headSha = parsed.data.headSha ?? execution.commit_sha ?? 'HEAD';

    const result = await this.notificationsService.postPrSummaryForExecution({
      organizationId: execution.organization_id,
      repositoryId: execution.repository_id,
      executionId: execution.id,
      prNumber,
      headSha,
      branch: execution.branch,
      status: execution.status,
      passed: summary.passed,
      failed: summary.failed,
      skipped: summary.skipped,
      total: summary.total,
      durationMs: summary.durationMs,
      coveragePercent: summary.coveragePercent,
    });

    if (!execution.pr_number) {
      await this.database.query(
        `UPDATE test_executions SET pr_number = $2 WHERE id = $1`,
        [execution.id, prNumber],
      );
    }

    return {
      executionId: execution.id,
      prNumber,
      checkRunId: result.checkRunId,
      conclusion: result.conclusion,
      markdownSummary: result.markdownSummary,
      notification: result.notification,
    };
  }

  async getLatestWeeklyQualityReport(
    actorUserId: string,
    rawOrgId: string,
  ): Promise<WeeklyQualityReportSingleResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const existingRes = await this.database.query<WeeklyReportRow>(
      `SELECT *
       FROM weekly_quality_reports
       WHERE organization_id = $1
       ORDER BY period_end DESC, created_at DESC
       LIMIT 1`,
      [organizationId],
    );
    if (existingRes.rows[0]) {
      return {
        report: mapWeeklyReportRow(existingRes.rows[0]),
        notificationsSent: 0,
      };
    }

    // Generate initial weekly report snapshot for an active organization if none exists yet
    return this.generateWeeklyQualityReport(actorUserId, organizationId, { notify: false });
  }

  async listWeeklyQualityReports(
    actorUserId: string,
    rawOrgId: string,
  ): Promise<WeeklyQualityReportListResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const res = await this.database.query<WeeklyReportRow>(
      `SELECT *
       FROM weekly_quality_reports
       WHERE organization_id = $1
       ORDER BY period_end DESC, created_at DESC
       LIMIT 26`,
      [organizationId],
    );

    return {
      organizationId,
      reports: res.rows.map(mapWeeklyReportRow),
    };
  }

  async generateWeeklyQualityReport(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown = {},
  ): Promise<WeeklyQualityReportSingleResponse> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, organizationId);

    const parsed = generateWeeklyReportSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid weekly report payload',
      });
    }

    const defaults = getDefaultWeeklyPeriod();
    const periodStart = parsed.data.periodStart
      ? new Date(parsed.data.periodStart)
      : defaults.periodStart;
    const periodEnd = parsed.data.periodEnd
      ? new Date(parsed.data.periodEnd)
      : defaults.periodEnd;

    if (periodEnd.getTime() <= periodStart.getTime()) {
      throw new BadRequestException('periodEnd must be after periodStart');
    }

    const windowMs = periodEnd.getTime() - periodStart.getTime();
    const prevStart = new Date(periodStart.getTime() - windowMs);
    const prevEnd = periodStart;

    const orgRes = await this.database.query<{ name: string }>(
      `SELECT name FROM organizations WHERE id = $1 LIMIT 1`,
      [organizationId],
    );
    const organizationName = orgRes.rows[0]?.name ?? 'Organization';

    const [
      execRes,
      prevExecRes,
      issuesRes,
      coverageRes,
      prCountRes,
      topFailingRes,
    ] = await Promise.all([
      this.database.query<{
        repository_id: string;
        status: string;
        summary: Partial<ExecutionSummary> | null;
      }>(
        `SELECT repository_id, status, summary
         FROM test_executions
         WHERE organization_id = $1
           AND created_at >= $2::timestamptz
           AND created_at <= $3::timestamptz`,
        [organizationId, periodStart.toISOString(), periodEnd.toISOString()],
      ),
      this.database.query<{ status: string }>(
        `SELECT status
         FROM test_executions
         WHERE organization_id = $1
           AND created_at >= $2::timestamptz
           AND created_at < $3::timestamptz
           AND status IN ('completed', 'failed', 'timeout', 'cancelled')`,
        [organizationId, prevStart.toISOString(), prevEnd.toISOString()],
      ),
      this.database.query<{
        open_count: string | number;
        new_count: string | number;
        critical_count: string | number;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'open')::int AS open_count,
           COUNT(*) FILTER (WHERE created_at >= $2::timestamptz AND created_at <= $3::timestamptz)::int AS new_count,
           COUNT(*) FILTER (WHERE status = 'open' AND severity = 'critical')::int AS critical_count
         FROM detected_issues
         WHERE organization_id = $1`,
        [organizationId, periodStart.toISOString(), periodEnd.toISOString()],
      ),
      this.database.query<{ metrics: Record<string, unknown> | null }>(
        `SELECT metrics
         FROM coverage_reports
         WHERE organization_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [organizationId],
      ),
      this.database.query<{ count: string | number }>(
        `SELECT COUNT(*)::int AS count
         FROM pr_check_runs
         WHERE organization_id = $1
           AND created_at >= $2::timestamptz
           AND created_at <= $3::timestamptz`,
        [organizationId, periodStart.toISOString(), periodEnd.toISOString()],
      ),
      this.database.query<{
        repository_id: string;
        repository_full_name: string;
        total_executions: string | number;
        failed_executions: string | number;
      }>(
        `SELECT
           te.repository_id,
           r.full_name AS repository_full_name,
           COUNT(*)::int AS total_executions,
           COUNT(*) FILTER (WHERE te.status IN ('failed', 'timeout'))::int AS failed_executions
         FROM test_executions te
         INNER JOIN repositories r ON r.id = te.repository_id
         WHERE te.organization_id = $1
           AND te.created_at >= $2::timestamptz
           AND te.created_at <= $3::timestamptz
         GROUP BY te.repository_id, r.full_name
         HAVING COUNT(*) FILTER (WHERE te.status IN ('failed', 'timeout')) > 0
         ORDER BY failed_executions DESC, total_executions DESC
         LIMIT 5`,
        [organizationId, periodStart.toISOString(), periodEnd.toISOString()],
      ),
    ]);

    const repoIds = new Set<string>();
    let completedExecutions = 0;
    let failedExecutions = 0;
    let timeoutExecutions = 0;
    let cancelledExecutions = 0;
    let totalTestCases = 0;
    let passedTestCases = 0;
    let failedTestCases = 0;
    let skippedTestCases = 0;
    let totalDurationMs = 0;

    for (const row of execRes.rows) {
      repoIds.add(row.repository_id);
      if (row.status === 'completed') completedExecutions++;
      else if (row.status === 'failed') failedExecutions++;
      else if (row.status === 'timeout') timeoutExecutions++;
      else if (row.status === 'cancelled') cancelledExecutions++;

      const s = normalizeSummary(row.summary);
      totalTestCases += s.total;
      passedTestCases += s.passed;
      failedTestCases += s.failed;
      skippedTestCases += s.skipped;
      totalDurationMs += s.durationMs;
    }

    const totalExecutions = execRes.rows.length;
    const averageDurationMs = totalExecutions > 0 ? totalDurationMs / totalExecutions : 0;

    const prevTotal = prevExecRes.rows.length;
    const prevCompleted = prevExecRes.rows.filter((r) => r.status === 'completed').length;

    const issueAgg = issuesRes.rows[0] ?? {
      open_count: 0,
      new_count: 0,
      critical_count: 0,
    };

    const covMetrics = coverageRes.rows[0]?.metrics ?? null;
    const latestCoveragePercent =
      readPct(covMetrics, 'linePercent') ?? readPct(covMetrics, 'lineCoverage');

    const topFailingRepositories: WeeklyTopFailingRepository[] = topFailingRes.rows.map(
      (r) => {
        const failed = Number(r.failed_executions);
        const total = Number(r.total_executions);
        return {
          repositoryId: r.repository_id,
          repositoryFullName: r.repository_full_name,
          failedExecutions: failed,
          totalExecutions: total,
          failureRatePercent: total > 0 ? Math.round((failed / total) * 1000) / 10 : 0,
        };
      },
    );

    const { metrics, summaryText } = buildWeeklyQualitySummary({
      organizationName,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      activeRepositories: repoIds.size,
      totalExecutions,
      completedExecutions,
      failedExecutions,
      timeoutExecutions,
      cancelledExecutions,
      previousTotalExecutions: prevTotal,
      previousCompletedExecutions: prevCompleted,
      totalTestCases,
      passedTestCases,
      failedTestCases,
      skippedTestCases,
      averageDurationMs,
      openIssuesCount: Number(issueAgg.open_count ?? 0),
      newIssuesCount: Number(issueAgg.new_count ?? 0),
      criticalIssuesCount: Number(issueAgg.critical_count ?? 0),
      latestCoveragePercent,
      prSummariesCount: Number(prCountRes.rows[0]?.count ?? 0),
      topFailingRepositories,
    });

    const upsertRes = await this.database.query<WeeklyReportRow>(
      `INSERT INTO weekly_quality_reports (
         organization_id, period_start, period_end, status, metrics, summary_text, generated_by
       )
       VALUES ($1, $2::timestamptz, $3::timestamptz, 'generated', $4::jsonb, $5, $6)
       ON CONFLICT (organization_id, period_start, period_end)
       DO UPDATE SET
         status = 'generated',
         metrics = EXCLUDED.metrics,
         summary_text = EXCLUDED.summary_text,
         generated_by = EXCLUDED.generated_by
       RETURNING *`,
      [
        organizationId,
        periodStart.toISOString(),
        periodEnd.toISOString(),
        JSON.stringify(metrics),
        summaryText,
        actorUserId,
      ],
    );

    const report = mapWeeklyReportRow(upsertRes.rows[0]);
    let notificationsSent = 0;

    if (parsed.data.notify) {
      const sent = await this.notificationsService.notifyWeeklyReport({
        organizationId,
        reportId: report.id,
        periodStart: report.periodStart,
        periodEnd: report.periodEnd,
        summaryText: report.summaryText,
      });
      notificationsSent = sent.length;
    }

    return {
      report,
      notificationsSent,
    };
  }
}
