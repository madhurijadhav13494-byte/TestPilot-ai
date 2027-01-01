import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../auth';
import { ReportsPage } from './ReportsPage';

const mockUser: AuthUser = {
  id: 'user-1',
  email: 'qa@acme.test',
  name: 'QA Engineer',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const EXEC_ID = '33333333-3333-4333-8333-333333333333';

function createFetchMock(role: 'admin' | 'developer' = 'admin') {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url.startsWith('/api/v1/orgs') && !url.includes(`/${ORG_ID}/`)) {
      return new Response(
        JSON.stringify({
          organizations: [
            {
              orgId: ORG_ID,
              id: ORG_ID,
              name: 'Acme Quality',
              slug: 'acme',
              role,
              plan: 'startup',
              memberCount: 3,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/execution-history')) {
      return new Response(
        JSON.stringify({
          organizationId: ORG_ID,
          total: 1,
          limit: 25,
          offset: 0,
          executions: [
            {
              id: EXEC_ID,
              executionId: EXEC_ID,
              organizationId: ORG_ID,
              repositoryId: 'repo-1',
              repositoryFullName: 'acme/web-app',
              branch: 'main',
              commitSha: 'abc1234',
              prNumber: 42,
              language: 'python',
              framework: 'pytest',
              environment: 'python-3.12',
              status: 'failed',
              summary: {
                total: 5,
                passed: 4,
                failed: 1,
                skipped: 0,
                durationMs: 1200,
                coveragePercent: 85,
              },
              error: 'AssertionError',
              workerId: 'worker-1',
              exitCode: 1,
              issuesCount: 2,
              criticalIssuesCount: 1,
              artifactsCount: 1,
              startedAt: '2026-12-31T10:00:00.000Z',
              finishedAt: '2026-12-31T10:01:00.000Z',
              createdAt: '2026-12-31T09:59:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/quality-reports/weekly')) {
      return new Response(
        JSON.stringify({
          organizationId: ORG_ID,
          reports: [
            {
              id: 'weekly-1',
              reportId: 'weekly-1',
              organizationId: ORG_ID,
              periodStart: '2026-12-24T00:00:00.000Z',
              periodEnd: '2026-12-31T00:00:00.000Z',
              status: 'generated',
              metrics: {
                activeRepositories: 1,
                totalExecutions: 5,
                completedExecutions: 4,
                failedExecutions: 1,
                timeoutExecutions: 0,
                cancelledExecutions: 0,
                passRatePercent: 80,
                previousPassRatePercent: 70,
                passRateDeltaPercent: 10,
                totalTestCases: 50,
                passedTestCases: 46,
                failedTestCases: 4,
                skippedTestCases: 0,
                averageDurationMs: 2200,
                openIssuesCount: 2,
                newIssuesCount: 1,
                criticalIssuesCount: 1,
                latestCoveragePercent: 85,
                prSummariesCount: 3,
                topFailingRepositories: [],
              },
              summaryText: 'Weekly Quality Report for Acme Quality: 80% pass rate.',
              generatedBy: 'user-1',
              createdAt: '2026-12-31T12:00:00.000Z',
              updatedAt: '2026-12-31T12:00:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/quality-report/weekly')) {
      return new Response(
        JSON.stringify({
          report: {
            id: 'weekly-1',
            reportId: 'weekly-1',
            organizationId: ORG_ID,
            periodStart: '2026-12-24T00:00:00.000Z',
            periodEnd: '2026-12-31T00:00:00.000Z',
            status: 'generated',
            metrics: {
              activeRepositories: 1,
              totalExecutions: 5,
              completedExecutions: 4,
              failedExecutions: 1,
              timeoutExecutions: 0,
              cancelledExecutions: 0,
              passRatePercent: 80,
              previousPassRatePercent: 70,
              passRateDeltaPercent: 10,
              totalTestCases: 50,
              passedTestCases: 46,
              failedTestCases: 4,
              skippedTestCases: 0,
              averageDurationMs: 2200,
              openIssuesCount: 2,
              newIssuesCount: 1,
              criticalIssuesCount: 1,
              latestCoveragePercent: 85,
              prSummariesCount: 3,
              topFailingRepositories: [],
            },
            summaryText: 'Weekly Quality Report for Acme Quality: 80% pass rate.',
            generatedBy: 'user-1',
            createdAt: '2026-12-31T12:00:00.000Z',
            updatedAt: '2026-12-31T12:00:00.000Z',
          },
          notificationsSent: method === 'POST' ? 2 : 0,
        }),
        { status: method === 'POST' ? 201 : 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/notification-settings')) {
      return new Response(
        JSON.stringify({
          organizationId: ORG_ID,
          emailOnFailedTests: true,
          emailOnCriticalIssues: true,
          prSummaries: true,
          weeklyReport: true,
          weeklyReportDay: 1,
          updatedBy: 'user-1',
          updatedAt: '2026-12-31T12:00:00.000Z',
          personalSubscription: {
            emailOnFailedTests: true,
            emailOnCriticalIssues: true,
            weeklyReport: true,
            isCustom: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/notifications')) {
      return new Response(
        JSON.stringify({
          organizationId: ORG_ID,
          total: 1,
          notifications: [
            {
              id: 'notif-1',
              organizationId: ORG_ID,
              repositoryId: 'repo-1',
              executionId: EXEC_ID,
              issueId: null,
              eventType: 'execution_failed',
              channel: 'email',
              recipientUserId: 'user-1',
              recipientEmail: 'qa@acme.test',
              subject: '[TestPilot AI] Test execution failed',
              body: '1 failed test',
              deliveryMode: 'recorded',
              deliveryState: 'recorded_local',
              error: null,
              createdAt: '2026-12-31T10:01:05.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes(`/executions/${EXEC_ID}/pr-summary`)) {
      return new Response(
        JSON.stringify({
          executionId: EXEC_ID,
          prNumber: 42,
          checkRunId: 'check-1',
          conclusion: 'failure',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes(`/executions/${EXEC_ID}/report`)) {
      return new Response('%PDF-1.4\n%%EOF\n', {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="tesypilot-execution-33333333.pdf"',
        },
      });
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  });
}

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', createFetchMock('admin'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders sign-in empty state when unauthenticated', () => {
    render(
      <ReportsPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(screen.getByTestId('reports-signin-cta')).toBeInTheDocument();
  });

  it('loads history, weekly report, notification settings, and supports PDF download and search', async () => {
    const fetchSpy = createFetchMock('admin');
    vi.stubGlobal('fetch', fetchSpy);

    render(
      <ReportsPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('reports-history-table')).toBeInTheDocument();
    });
    expect(screen.getByTestId('reports-history-table')).toHaveTextContent('acme/web-app');
    expect(screen.getByTestId('weekly-report-summary')).toHaveTextContent('80% pass rate');
    expect(screen.getByTestId('notifications-log-table')).toHaveTextContent('execution_failed');

    // Trigger PDF export
    fireEvent.click(screen.getByTestId(`export-pdf-${EXEC_ID}`));
    await waitFor(() => {
      expect(screen.getByTestId('reports-notice')).toHaveTextContent('Downloaded PDF report');
    });

    // Search history
    fireEvent.change(screen.getByTestId('reports-search-input'), {
      target: { value: 'web-app' },
    });
    fireEvent.click(screen.getByTestId('reports-search-button'));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('q=web-app'),
        expect.anything(),
      );
    });

    // Generate weekly report
    fireEvent.click(screen.getByTestId('generate-weekly-report-button'));
    await waitFor(() => {
      expect(screen.getByTestId('reports-notice')).toHaveTextContent(
        'Weekly quality report generated (2 notification(s) dispatched).',
      );
    });
    expect(screen.getByTestId('weekly-reports-history')).toBeInTheDocument();

    // Search with framework, PR #, and date filters
    fireEvent.change(screen.getByTestId('reports-framework-filter'), {
      target: { value: 'pytest' },
    });
    fireEvent.change(screen.getByTestId('reports-pr-filter'), {
      target: { value: '42' },
    });
    fireEvent.change(screen.getByTestId('reports-from-date-filter'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByTestId('reports-to-date-filter'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.click(screen.getByTestId('reports-search-button'));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('framework=pytest'),
        expect.anything(),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('prNumber=42'),
        expect.anything(),
      );
    });

    // Send PR test summary from history row
    fireEvent.click(screen.getByTestId(`send-pr-summary-${EXEC_ID}`));
    await waitFor(() => {
      expect(screen.getByTestId('reports-notice')).toHaveTextContent(
        'PR #42 test summary recorded (failure).',
      );
    });

    // Filter notifications by event type
    fireEvent.change(screen.getByTestId('notifications-event-filter'), {
      target: { value: 'critical_issue' },
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('eventType=critical_issue'),
        expect.anything(),
      );
    });

    // Admin can adjust weekly report day
    expect(screen.getByTestId('setting-weekly-report-day')).not.toBeDisabled();
  });

  it('disables org notification settings controls for non-admin members', async () => {
    vi.stubGlobal('fetch', createFetchMock('developer'));

    render(
      <ReportsPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('setting-email-failed-tests')).toBeInTheDocument();
    });
    expect(screen.getByTestId('setting-email-failed-tests')).toBeDisabled();
    expect(screen.getByTestId('setting-weekly-report-day')).toBeDisabled();
    expect(screen.queryByTestId('save-notification-settings-button')).not.toBeInTheDocument();
    expect(screen.getByTestId('personal-email-failed-tests')).not.toBeDisabled();
  });
});
