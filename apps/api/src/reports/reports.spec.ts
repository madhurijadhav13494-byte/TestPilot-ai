import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../common/database';
import type { OrganizationsService } from '../organizations';
import { buildExecutionReportCsv, buildExecutionReportJson } from './exports';
import { NotificationsService } from './notifications';
import { buildExecutionReportPdf } from './pdf';
import { ReportsService } from './reports.service';
import type { ExecutionReportData } from './reports.types';
import { buildWeeklyQualitySummary } from './weekly';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const REPO_ID = '22222222-2222-4222-8222-222222222222';
const EXEC_ID = '33333333-3333-4333-8333-333333333333';
const USER_ADMIN = '44444444-4444-4444-8444-444444444444';
const USER_DEV = '55555555-5555-4555-8555-555555555555';
const USER_OUTSIDER = '66666666-6666-4666-8666-666666666666';
const ISSUE_ID = '77777777-7777-4777-8777-777777777777';

const sampleReportData: ExecutionReportData = {
  generatedAt: '2026-12-31T12:00:00.000Z',
  execution: {
    id: EXEC_ID,
    organizationId: ORG_ID,
    organizationName: 'Acme Quality',
    repositoryId: REPO_ID,
    repositoryFullName: 'acme/web-app',
    branch: 'main',
    commitSha: 'abc1234def5678',
    prNumber: 42,
    language: 'python',
    framework: 'pytest',
    environment: 'python-3.12',
    status: 'failed',
    workerId: 'worker-1',
    exitCode: 1,
    error: '1 test failed (AssertionError)',
    startedAt: '2026-12-31T11:58:00.000Z',
    finishedAt: '2026-12-31T11:59:00.000Z',
    createdAt: '2026-12-31T11:57:50.000Z',
    summary: {
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
      durationMs: 1200,
      coveragePercent: 84.5,
    },
    testTargets: ['tests/test_auth.py'],
    command: ['pytest', '-q'],
  },
  testResults: [
    {
      name: 'test_login_ok',
      file: 'tests/test_auth.py',
      status: 'passed',
      durationMs: 400,
      errorMessage: null,
      stackTrace: null,
    },
    {
      name: 'test_token_refresh, "edge" case',
      file: 'tests/test_auth.py',
      status: 'failed',
      durationMs: 800,
      errorMessage: 'Expected 200, got (401)\\denied',
      stackTrace: 'AssertionError: Expected 200\n  at tests/test_auth.py:42',
    },
  ],
  stackTraces: [
    {
      testName: 'test_token_refresh',
      message: 'Expected 200',
      file: 'tests/test_auth.py',
      line: 42,
      column: 5,
      raw: 'AssertionError: Expected 200\n  at tests/test_auth.py:42',
    },
  ],
  logs: ['pytest started', '1 passed, 1 failed'],
  artifacts: [
    {
      id: 'art-1',
      name: 'junit.xml',
      artifactType: 'junit',
      mimeType: 'application/xml',
      sizeBytes: 256,
      createdAt: '2026-12-31T11:59:00.000Z',
    },
  ],
  issues: [
    {
      id: ISSUE_ID,
      title: 'Token refresh returns 401',
      category: 'auth',
      kind: 'confirmed_failure',
      severity: 'critical',
      status: 'open',
      filePath: 'src/auth.py',
      lineStart: 88,
      remediation: 'Refresh signing key lookup',
      confidence: 0.95,
      createdAt: '2026-12-31T11:59:10.000Z',
    },
  ],
  history: [
    {
      id: 'hist-1',
      eventType: 'failed',
      status: 'failed',
      actorType: 'worker',
      actorId: 'worker-1',
      message: 'Execution failed',
      createdAt: '2026-12-31T11:59:00.000Z',
    },
  ],
};

describe('Report Builders (Story 9.1)', () => {
  it('generates a valid multi-page PDF 1.4 buffer with complete results', () => {
    const manyTests = Array.from({ length: 70 }, (_, idx) => ({
      name: `test_case_${idx}`,
      file: `tests/suite_${idx}.py`,
      status: idx % 5 === 0 ? ('failed' as const) : ('passed' as const),
      durationMs: 25 + idx,
      errorMessage: idx % 5 === 0 ? 'Assertion failed (expected != actual)' : null,
      stackTrace: null,
    }));
    const pdf = buildExecutionReportPdf({ ...sampleReportData, testResults: manyTests });
    const text = pdf.toString('utf8');

    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('xref');
    expect(text).toContain('%%EOF');
    expect(text).toContain('acme/web-app');
    expect(text).toContain('test_case_0');
    expect(text).toContain('test_case_69');
    expect(text).toContain('Page 2 of');
    expect(text).toContain('Token refresh returns 401');
  });

  it('escapes special PDF characters safely', () => {
    const pdf = buildExecutionReportPdf(sampleReportData);
    const text = pdf.toString('utf8');
    expect(text).toContain('\\(401\\)\\\\denied');
  });

  it('exports complete JSON report', () => {
    const jsonBuf = buildExecutionReportJson(sampleReportData);
    const parsed = JSON.parse(jsonBuf.toString('utf8')) as ExecutionReportData;
    expect(parsed.execution.id).toBe(EXEC_ID);
    expect(parsed.testResults).toHaveLength(2);
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.artifacts).toHaveLength(1);
  });

  it('exports RFC 4180 CSV with escaped cells, summary, test cases, and issues', () => {
    const csv = buildExecutionReportCsv(sampleReportData).toString('utf8');
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toContain('record_type,execution_id');
    expect(lines[1]).toContain('summary,');
    expect(csv).toContain('"test_token_refresh, ""edge"" case"');
    expect(csv).toContain('issue,');
    expect(csv).toContain('Token refresh returns 401');
  });
});

describe('Weekly Quality Report Builder (Story 9.3)', () => {
  it('computes pass rate, trend delta, and readable summary text', () => {
    const { metrics, summaryText } = buildWeeklyQualitySummary({
      organizationName: 'Acme Quality',
      periodStart: '2026-12-24T00:00:00.000Z',
      periodEnd: '2026-12-31T00:00:00.000Z',
      activeRepositories: 3,
      totalExecutions: 10,
      completedExecutions: 8,
      failedExecutions: 2,
      timeoutExecutions: 0,
      cancelledExecutions: 0,
      previousTotalExecutions: 10,
      previousCompletedExecutions: 7,
      totalTestCases: 100,
      passedTestCases: 92,
      failedTestCases: 6,
      skippedTestCases: 2,
      averageDurationMs: 4500,
      openIssuesCount: 4,
      newIssuesCount: 2,
      criticalIssuesCount: 1,
      latestCoveragePercent: 86.4,
      prSummariesCount: 5,
      topFailingRepositories: [
        {
          repositoryId: REPO_ID,
          repositoryFullName: 'acme/web-app',
          failedExecutions: 2,
          totalExecutions: 5,
          failureRatePercent: 40,
        },
      ],
    });

    expect(metrics.passRatePercent).toBe(80);
    expect(metrics.passRateDeltaPercent).toBe(10);
    expect(summaryText).toContain('80% pass rate');
    expect(summaryText).toContain('+10% vs prior week');
    expect(summaryText).toContain('86.4%');
    expect(summaryText).toContain('PR test summaries delivered: 5');
  });
});

describe('NotificationsService (Story 9.2)', () => {
  it('sends execution failure email only to subscribed org members', async () => {
    const insertedRows: Array<Record<string, unknown>> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM organization_notification_settings')) {
        return {
          rows: [
            {
              email_on_failed_tests: true,
              email_on_critical_issues: true,
              pr_summaries_enabled: true,
              weekly_report_enabled: true,
              weekly_report_day: 1,
            },
          ],
        };
      }
      if (sql.includes('FROM organization_members')) {
        return {
          rows: [
            {
              user_id: USER_ADMIN,
              email: 'admin@acme.test',
              name: 'Admin',
              email_on_failed_tests: true,
              email_on_critical_issues: true,
              weekly_report: true,
            },
            {
              user_id: USER_DEV,
              email: 'muted@acme.test',
              name: 'Muted Dev',
              email_on_failed_tests: false,
              email_on_critical_issues: true,
              weekly_report: false,
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO notifications_log')) {
        const row = {
          id: `notif-${insertedRows.length + 1}`,
          organization_id: params[0],
          repository_id: params[1],
          execution_id: params[2],
          issue_id: params[3],
          event_type: params[4],
          channel: params[5],
          recipient_user_id: params[6],
          recipient_email: params[7],
          subject: params[8],
          body: params[9],
          delivery_mode: params[10],
          delivery_state: params[11],
          error: params[12],
          metadata: JSON.parse(String(params[13])),
          created_at: new Date().toISOString(),
        };
        insertedRows.push(row);
        return { rows: [row] };
      }
      return { rows: [] };
    });

    const service = new NotificationsService({ query } as unknown as DatabaseService);
    const sent = await service.notifyExecutionFailed({
      organizationId: ORG_ID,
      repositoryId: REPO_ID,
      executionId: EXEC_ID,
      branch: 'main',
      status: 'failed',
      framework: 'pytest',
      passed: 1,
      failed: 1,
      total: 2,
      error: 'boom',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].recipientEmail).toBe('admin@acme.test');
    expect(sent[0].eventType).toBe('execution_failed');
  });

  it('posts PR test summary check run and logs pr_summary notification', async () => {
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM organization_notification_settings')) {
        return { rows: [] }; // defaults to enabled
      }
      if (sql.includes('INSERT INTO pr_check_runs')) {
        return { rows: [{ id: 'check-1' }] };
      }
      if (sql.includes('INSERT INTO notifications_log')) {
        return {
          rows: [
            {
              id: 'notif-pr-1',
              organization_id: params[0],
              repository_id: params[1],
              execution_id: params[2],
              issue_id: null,
              event_type: params[4],
              channel: params[5],
              recipient_user_id: null,
              recipient_email: null,
              subject: params[8],
              body: params[9],
              delivery_mode: params[10],
              delivery_state: params[11],
              error: null,
              metadata: JSON.parse(String(params[13])),
              created_at: new Date().toISOString(),
            },
          ],
        };
      }
      return { rows: [] };
    });

    const service = new NotificationsService({ query } as unknown as DatabaseService);
    const result = await service.postPrSummaryForExecution({
      organizationId: ORG_ID,
      repositoryId: REPO_ID,
      executionId: EXEC_ID,
      prNumber: 42,
      headSha: 'abc1234',
      branch: 'feat/reports',
      status: 'completed',
      passed: 12,
      failed: 0,
      skipped: 1,
      total: 13,
      durationMs: 2500,
      coveragePercent: 88.2,
    });

    expect(result.checkRunId).toBe('check-1');
    expect(result.conclusion).toBe('success');
    expect(result.markdownSummary).toContain('PR #42');
    expect(result.notification.eventType).toBe('pr_summary');
    expect(result.notification.channel).toBe('github_pr');
  });
});

describe('ReportsService (Stories 9.1-9.3)', () => {
  let orgRole: 'admin' | 'developer' | 'not_member';
  let dbQuery: ReturnType<typeof vi.fn>;
  let orgService: OrganizationsService;
  let notificationsService: NotificationsService;
  let service: ReportsService;

  beforeEach(() => {
    orgRole = 'admin';
    orgService = {
      requireMembershipOrNotFound: vi.fn(async (userId: string) => {
        if (userId === USER_OUTSIDER || orgRole === 'not_member') {
          throw new NotFoundException('Organization not found');
        }
        return { role: orgRole };
      }),
    } as unknown as OrganizationsService;

    notificationsService = {
      notifyWeeklyReport: vi.fn(async () => [{ id: 'w-notif-1' }]),
      postPrSummaryForExecution: vi.fn(async () => ({
        checkRunId: 'check-99',
        conclusion: 'failure',
        markdownSummary: '### TesyPilot AI Tests — **FAILED**',
        notification: {
          id: 'notif-99',
          organizationId: ORG_ID,
          repositoryId: REPO_ID,
          executionId: EXEC_ID,
          issueId: null,
          eventType: 'pr_summary',
          channel: 'github_pr',
          recipientUserId: null,
          recipientEmail: null,
          subject: 'PR #77 Test Summary',
          body: 'summary',
          deliveryMode: 'recorded',
          deliveryState: 'recorded_local',
          error: null,
          metadata: {},
          createdAt: new Date().toISOString(),
        },
      })),
    } as unknown as NotificationsService;

    dbQuery = vi.fn(async (sql: string) => {
      if (sql.includes('AS issues_count')) {
        return {
          rows: [
            {
              id: EXEC_ID,
              organization_id: ORG_ID,
              repository_id: REPO_ID,
              repository_full_name: 'acme/web-app',
              branch: 'main',
              commit_sha: 'abc1234',
              pr_number: 42,
              language: 'python',
              framework: 'pytest',
              environment: 'python-3.12',
              status: 'failed',
              summary: { total: 2, passed: 1, failed: 1, skipped: 0, durationMs: 1200 },
              error: 'AssertionError',
              worker_id: 'worker-1',
              exit_code: 1,
              issues_count: 1,
              critical_issues_count: 1,
              artifacts_count: 1,
              started_at: '2026-12-31T10:00:00.000Z',
              finished_at: '2026-12-31T10:01:00.000Z',
              created_at: '2026-12-31T09:59:00.000Z',
            },
          ],
        };
      }
      if (sql.includes('FROM test_executions te') && sql.includes('INNER JOIN organizations o')) {
        return {
          rows: [
            {
              id: EXEC_ID,
              organization_id: ORG_ID,
              organization_name: 'Acme Quality',
              repository_id: REPO_ID,
              repository_full_name: 'acme/web-app',
              worker_id: 'worker-1',
              branch: 'main',
              commit_sha: 'abc1234',
              pr_number: 42,
              language: 'python',
              framework: 'pytest',
              environment: 'python-3.12',
              status: 'failed',
              test_targets: ['tests/test_auth.py'],
              command: ['pytest'],
              exit_code: 1,
              summary: { total: 2, passed: 1, failed: 1, skipped: 0, durationMs: 1200 },
              test_results: sampleReportData.testResults,
              logs: ['run started'],
              stack_traces: sampleReportData.stackTraces,
              error: 'AssertionError',
              started_at: '2026-12-31T10:00:00.000Z',
              finished_at: '2026-12-31T10:01:00.000Z',
              created_at: '2026-12-31T09:59:00.000Z',
            },
          ],
        };
      }
      if (sql.includes('FROM execution_artifacts')) {
        return { rows: [] };
      }
      if (sql.includes('FROM detected_issues') && sql.includes('ORDER BY created_at DESC')) {
        return { rows: [] };
      }
      if (sql.includes('FROM execution_history')) {
        return { rows: [] };
      }
      if (sql.includes('COUNT(*)::int AS total')) {
        return { rows: [{ total: 1 }] };
      }
      if (sql.includes('FROM organization_notification_settings')) {
        return { rows: [] };
      }
      if (sql.includes('FROM notification_subscriptions')) {
        return { rows: [] };
      }
      if (sql.includes('FROM organizations WHERE id = $1')) {
        return { rows: [{ name: 'Acme Quality' }] };
      }
      if (sql.includes('FROM test_executions') && sql.includes('created_at >=')) {
        return {
          rows: [
            {
              repository_id: REPO_ID,
              status: 'completed',
              summary: { total: 10, passed: 10, failed: 0, skipped: 0, durationMs: 2000 },
            },
          ],
        };
      }
      if (sql.includes('open_count')) {
        return { rows: [{ open_count: 2, new_count: 1, critical_count: 1 }] };
      }
      if (sql.includes('FROM coverage_reports')) {
        return { rows: [{ metrics: { linePercent: 85.2 } }] };
      }
      if (sql.includes('FROM pr_check_runs')) {
        return { rows: [{ count: 3 }] };
      }
      if (sql.includes('INSERT INTO weekly_quality_reports')) {
        return {
          rows: [
            {
              id: 'weekly-1',
              organization_id: ORG_ID,
              period_start: '2026-12-24T00:00:00.000Z',
              period_end: '2026-12-31T00:00:00.000Z',
              status: 'generated',
              metrics: { totalExecutions: 1, passRatePercent: 100 },
              summary_text: 'Weekly summary',
              generated_by: USER_ADMIN,
              created_at: '2026-12-31T12:00:00.000Z',
              updated_at: '2026-12-31T12:00:00.000Z',
            },
          ],
        };
      }
      return { rows: [] };
    });

    service = new ReportsService(
      { query: dbQuery } as unknown as DatabaseService,
      orgService,
      notificationsService,
    );
  });

  it('downloads PDF, JSON, and CSV reports for org members and denies outsiders', async () => {
    const pdf = await service.generateExecutionReport(USER_ADMIN, EXEC_ID, 'pdf');
    expect(pdf.contentType).toBe('application/pdf');
    expect(pdf.filename).toMatch(/\.pdf$/);
    expect(pdf.buffer.toString('utf8').startsWith('%PDF-1.4')).toBe(true);

    const json = await service.generateExecutionReport(USER_ADMIN, EXEC_ID, 'json');
    expect(json.contentType).toContain('application/json');
    expect(JSON.parse(json.buffer.toString('utf8')).execution.id).toBe(EXEC_ID);

    const csv = await service.generateExecutionReport(USER_ADMIN, EXEC_ID, 'csv');
    expect(csv.contentType).toContain('text/csv');
    expect(csv.buffer.toString('utf8')).toContain('test_login_ok');

    await expect(
      service.generateExecutionReport(USER_OUTSIDER, EXEC_ID, 'pdf'),
    ).rejects.toThrow(NotFoundException);
  });

  it('searches execution history with filters and returns counts', async () => {
    const res = await service.searchExecutionHistory(USER_ADMIN, ORG_ID, {
      q: 'acme',
      status: 'failed',
      branch: 'main',
    });
    expect(res.total).toBe(1);
    expect(res.executions[0].repositoryFullName).toBe('acme/web-app');
    expect(res.executions[0].criticalIssuesCount).toBe(1);
  });

  it('forbids non-admins from updating org notification settings', async () => {
    orgRole = 'developer';
    await expect(
      service.updateNotificationSettings(USER_DEV, ORG_ID, { emailOnFailedTests: false }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('generates weekly quality report and notifies subscribed members', async () => {
    const res = await service.generateWeeklyQualityReport(USER_ADMIN, ORG_ID, {
      notify: true,
    });
    expect(res.report.id).toBe('weekly-1');
    expect(res.notificationsSent).toBe(1);
  });
});
