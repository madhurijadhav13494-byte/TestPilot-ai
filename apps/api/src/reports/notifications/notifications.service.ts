import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { formatPrTestSummary } from '../../github/checks/github-checks.service';
import type {
  NotificationChannel,
  NotificationDeliveryMode,
  NotificationDeliveryState,
  NotificationEventType,
  NotificationLogEntry,
} from '../reports.types';

interface OrgSettingsRow {
  email_on_failed_tests: boolean;
  email_on_critical_issues: boolean;
  pr_summaries_enabled: boolean;
  weekly_report_enabled: boolean;
  weekly_report_day: number;
}

interface SubscribedMemberRow {
  user_id: string;
  email: string;
  name: string;
  email_on_failed_tests: boolean | null;
  email_on_critical_issues: boolean | null;
  weekly_report: boolean | null;
}

interface NotificationLogRow {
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
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export function mapNotificationRow(row: NotificationLogRow): NotificationLogEntry {
  return {
    id: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    executionId: row.execution_id,
    issueId: row.issue_id,
    eventType: row.event_type as NotificationEventType,
    channel: row.channel as NotificationChannel,
    recipientUserId: row.recipient_user_id,
    recipientEmail: row.recipient_email,
    subject: row.subject,
    body: row.body,
    deliveryMode: row.delivery_mode as NotificationDeliveryMode,
    deliveryState: row.delivery_state as NotificationDeliveryState,
    error: row.error,
    metadata: row.metadata ?? {},
    createdAt: toIso(row.created_at),
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly database: DatabaseService,
    @Optional() private readonly configService?: ConfigService<EnvConfig, true>,
  ) {}

  private getAlertWebhookUrl(): string | null {
    const fromConfig = this.configService?.get('ALERT_WEBHOOK_URL', { infer: true });
    const raw = fromConfig ?? process.env.NOTIFICATION_WEBHOOK_URL ?? process.env.ALERT_WEBHOOK_URL;
    return raw && raw.trim().length > 0 ? raw.trim() : null;
  }

  private async getOrgSettings(organizationId: string): Promise<OrgSettingsRow> {
    const res = await this.database.query<OrgSettingsRow>(
      `SELECT email_on_failed_tests, email_on_critical_issues, pr_summaries_enabled, weekly_report_enabled, weekly_report_day
       FROM organization_notification_settings
       WHERE organization_id = $1
       LIMIT 1`,
      [organizationId],
    );
    return (
      res.rows[0] ?? {
        email_on_failed_tests: true,
        email_on_critical_issues: true,
        pr_summaries_enabled: true,
        weekly_report_enabled: true,
        weekly_report_day: 1,
      }
    );
  }

  private async getSubscribedMembers(
    organizationId: string,
    preference: 'email_on_failed_tests' | 'email_on_critical_issues' | 'weekly_report',
  ): Promise<SubscribedMemberRow[]> {
    const res = await this.database.query<SubscribedMemberRow>(
      `SELECT
         om.user_id,
         u.email,
         u.name,
         ns.email_on_failed_tests,
         ns.email_on_critical_issues,
         ns.weekly_report
       FROM organization_members om
       INNER JOIN users u ON u.id = om.user_id
       LEFT JOIN notification_subscriptions ns
         ON ns.organization_id = om.organization_id AND ns.user_id = om.user_id
       WHERE om.organization_id = $1
       ORDER BY om.created_at ASC`,
      [organizationId],
    );

    return res.rows.filter((row) => {
      const value = row[preference];
      return value === null || value === undefined ? true : Boolean(value);
    });
  }

  private async deliverEmailPayload(payload: {
    to: string;
    subject: string;
    body: string;
    eventType: NotificationEventType;
    organizationId: string;
  }): Promise<{
    deliveryMode: NotificationDeliveryMode;
    deliveryState: NotificationDeliveryState;
    error: string | null;
  }> {
    const webhookUrl = this.getAlertWebhookUrl();
    if (!webhookUrl) {
      return {
        deliveryMode: 'recorded',
        deliveryState: 'recorded_local',
        error: null,
      };
    }

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          ...payload,
          sentAt: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        return {
          deliveryMode: 'webhook',
          deliveryState: 'failed',
          error: `Webhook returned HTTP ${response.status}`,
        };
      }
      return {
        deliveryMode: 'webhook',
        deliveryState: 'delivered',
        error: null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Notification webhook failed: ${message}`);
      return {
        deliveryMode: 'webhook',
        deliveryState: 'failed',
        error: message,
      };
    }
  }

  private async recordNotification(input: {
    organizationId: string;
    repositoryId?: string | null;
    executionId?: string | null;
    issueId?: string | null;
    eventType: NotificationEventType;
    channel: NotificationChannel;
    recipientUserId?: string | null;
    recipientEmail?: string | null;
    subject: string;
    body: string;
    deliveryMode: NotificationDeliveryMode;
    deliveryState: NotificationDeliveryState;
    error?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<NotificationLogEntry> {
    const res = await this.database.query<NotificationLogRow>(
      `INSERT INTO notifications_log (
         organization_id, repository_id, execution_id, issue_id,
         event_type, channel, recipient_user_id, recipient_email,
         subject, body, delivery_mode, delivery_state, error, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
       RETURNING *`,
      [
        input.organizationId,
        input.repositoryId ?? null,
        input.executionId ?? null,
        input.issueId ?? null,
        input.eventType,
        input.channel,
        input.recipientUserId ?? null,
        input.recipientEmail ?? null,
        input.subject,
        input.body,
        input.deliveryMode,
        input.deliveryState,
        input.error ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapNotificationRow(res.rows[0]);
  }

  async notifyExecutionFailed(input: {
    organizationId: string;
    repositoryId: string;
    executionId: string;
    branch: string;
    status: string;
    framework: string;
    passed: number;
    failed: number;
    total: number;
    error: string | null;
  }): Promise<NotificationLogEntry[]> {
    const settings = await this.getOrgSettings(input.organizationId);
    if (!settings.email_on_failed_tests) {
      return [];
    }

    const members = await this.getSubscribedMembers(
      input.organizationId,
      'email_on_failed_tests',
    );
    if (members.length === 0) {
      return [];
    }

    const subject = `[TesyPilot AI] Test execution ${input.status} on ${input.branch} (${input.failed} failed)`;
    const body = [
      `Execution ${input.executionId} finished with status '${input.status}'.`,
      `Branch: ${input.branch} | Framework: ${input.framework}`,
      `Summary: ${input.passed}/${input.total} passed, ${input.failed} failed.`,
      input.error ? `Error: ${input.error}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const sent: NotificationLogEntry[] = [];
    for (const member of members) {
      const delivery = await this.deliverEmailPayload({
        to: member.email,
        subject,
        body,
        eventType: 'execution_failed',
        organizationId: input.organizationId,
      });
      sent.push(
        await this.recordNotification({
          organizationId: input.organizationId,
          repositoryId: input.repositoryId,
          executionId: input.executionId,
          eventType: 'execution_failed',
          channel: 'email',
          recipientUserId: member.user_id,
          recipientEmail: member.email,
          subject,
          body,
          deliveryMode: delivery.deliveryMode,
          deliveryState: delivery.deliveryState,
          error: delivery.error,
          metadata: {
            branch: input.branch,
            status: input.status,
            failed: input.failed,
            total: input.total,
          },
        }),
      );
    }
    return sent;
  }

  async notifyCriticalIssue(input: {
    organizationId: string;
    repositoryId: string;
    executionId: string | null;
    issueId: string;
    title: string;
    category: string;
    filePath: string;
    remediation: string;
  }): Promise<NotificationLogEntry[]> {
    const settings = await this.getOrgSettings(input.organizationId);
    if (!settings.email_on_critical_issues) {
      return [];
    }

    const members = await this.getSubscribedMembers(
      input.organizationId,
      'email_on_critical_issues',
    );
    if (members.length === 0) {
      return [];
    }

    const subject = `[TesyPilot AI] CRITICAL issue detected: ${input.title}`;
    const body = [
      `A critical issue was detected in repository ${input.repositoryId}.`,
      `Title: ${input.title}`,
      `Category: ${input.category} | File: ${input.filePath || 'N/A'}`,
      input.remediation ? `Remediation: ${input.remediation}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const sent: NotificationLogEntry[] = [];
    for (const member of members) {
      const delivery = await this.deliverEmailPayload({
        to: member.email,
        subject,
        body,
        eventType: 'critical_issue',
        organizationId: input.organizationId,
      });
      sent.push(
        await this.recordNotification({
          organizationId: input.organizationId,
          repositoryId: input.repositoryId,
          executionId: input.executionId,
          issueId: input.issueId,
          eventType: 'critical_issue',
          channel: 'email',
          recipientUserId: member.user_id,
          recipientEmail: member.email,
          subject,
          body,
          deliveryMode: delivery.deliveryMode,
          deliveryState: delivery.deliveryState,
          error: delivery.error,
          metadata: {
            severity: 'critical',
            category: input.category,
            filePath: input.filePath,
          },
        }),
      );
    }
    return sent;
  }

  async notifyWeeklyReport(input: {
    organizationId: string;
    reportId: string;
    periodStart: string;
    periodEnd: string;
    summaryText: string;
  }): Promise<NotificationLogEntry[]> {
    const settings = await this.getOrgSettings(input.organizationId);
    if (!settings.weekly_report_enabled) {
      return [];
    }

    const members = await this.getSubscribedMembers(input.organizationId, 'weekly_report');
    if (members.length === 0) {
      return [];
    }

    const subject = `[TesyPilot AI] Weekly Quality Report (${input.periodStart.slice(0, 10)} - ${input.periodEnd.slice(0, 10)})`;
    const sent: NotificationLogEntry[] = [];
    for (const member of members) {
      const delivery = await this.deliverEmailPayload({
        to: member.email,
        subject,
        body: input.summaryText,
        eventType: 'weekly_report',
        organizationId: input.organizationId,
      });
      sent.push(
        await this.recordNotification({
          organizationId: input.organizationId,
          eventType: 'weekly_report',
          channel: 'email',
          recipientUserId: member.user_id,
          recipientEmail: member.email,
          subject,
          body: input.summaryText,
          deliveryMode: delivery.deliveryMode,
          deliveryState: delivery.deliveryState,
          error: delivery.error,
          metadata: {
            reportId: input.reportId,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
          },
        }),
      );
    }
    return sent;
  }

  async postPrSummaryForExecution(input: {
    organizationId: string;
    repositoryId: string;
    executionId: string;
    prNumber: number;
    headSha: string;
    branch: string | null;
    status: string;
    passed: number;
    failed: number;
    skipped: number;
    total: number;
    durationMs: number;
    coveragePercent: number | null;
  }): Promise<{
    checkRunId: string | null;
    conclusion: string;
    markdownSummary: string;
    notification: NotificationLogEntry;
  }> {
    const settings = await this.getOrgSettings(input.organizationId);
    const conclusion =
      input.status === 'timeout'
        ? 'timed_out'
        : input.status === 'cancelled'
          ? 'cancelled'
          : input.status === 'failed' || input.failed > 0
            ? 'failure'
            : 'success';
    const commitStatusState =
      conclusion === 'success'
        ? 'success'
        : conclusion === 'failure'
          ? 'failure'
          : 'error';
    const executionStatus =
      input.status === 'completed' ||
      input.status === 'failed' ||
      input.status === 'timeout' ||
      input.status === 'cancelled'
        ? input.status
        : 'completed';

    const { shortSummary, markdownComment } = formatPrTestSummary({
      checkName: 'TesyPilot AI Tests',
      conclusion,
      prNumber: input.prNumber,
      headSha: input.headSha,
      branch: input.branch,
      testsPassed: input.passed,
      testsFailed: input.failed,
      testsSkipped: input.skipped,
      testsTotal: input.total,
      durationMs: input.durationMs,
      coveragePercent: input.coveragePercent,
    });

    const deliveryState: NotificationDeliveryState = settings.pr_summaries_enabled
      ? 'recorded_local'
      : 'skipped';

    let checkRunId: string | null = null;
    if (settings.pr_summaries_enabled) {
      const checkRes = await this.database.query<{ id: string }>(
        `INSERT INTO pr_check_runs (
           organization_id, repository_id, pr_number, head_sha, branch,
           check_name, execution_status, conclusion, commit_status_state,
           tests_passed, tests_failed, tests_skipped, tests_total,
           duration_ms, coverage_percent, summary,
           status_delivery_mode, status_delivery_state,
           comment_enabled, comment_posted, comment_body, comment_delivery_state
         )
         VALUES (
           $1, $2, $3, $4, $5,
           'TesyPilot AI Tests', $6, $7, $8,
           $9, $10, $11, $12,
           $13, $14, $15,
           'recorded', 'recorded_local',
           true, false, $16, 'recorded_local'
         )
         RETURNING id`,
        [
          input.organizationId,
          input.repositoryId,
          input.prNumber,
          input.headSha,
          input.branch,
          executionStatus,
          conclusion,
          commitStatusState,
          input.passed,
          input.failed,
          input.skipped,
          input.total,
          input.durationMs,
          input.coveragePercent,
          shortSummary,
          markdownComment,
        ],
      );
      checkRunId = checkRes.rows[0]?.id ?? null;
    }

    const notification = await this.recordNotification({
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      executionId: input.executionId,
      eventType: 'pr_summary',
      channel: 'github_pr',
      subject: `PR #${input.prNumber} Test Summary — ${conclusion.toUpperCase()}`,
      body: markdownComment,
      deliveryMode: 'recorded',
      deliveryState,
      metadata: {
        prNumber: input.prNumber,
        headSha: input.headSha,
        conclusion,
        checkRunId,
      },
    });

    return {
      checkRunId,
      conclusion,
      markdownSummary: markdownComment,
      notification,
    };
  }
}
