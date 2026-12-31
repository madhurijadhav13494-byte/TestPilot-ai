import { render, screen, waitFor } from '@testing-library/react';
import { DashboardPage } from './DashboardPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('DashboardPage (T078)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state', () => {
    render(
      <DashboardPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(screen.getByTestId('module-page-dashboard')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Quality Dashboard' })).toBeInTheDocument();
  });

  it('renders all twelve dashboard sections when data exists', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }), { status: 200 });
      }
      if (url.includes('/api/v1/orgs/org-1/dashboard')) {
        return new Response(
          JSON.stringify({
            organizationId: 'org-1',
            filters: {},
            repositories: [{ id: 'repo-1', fullName: 'alpha/api' }],
            totals: {
              repositoriesCount: 1,
              executionsCount: 2,
              testsTotal: 10,
              testsPassed: 9,
              testsFailed: 1,
              testsSkipped: 0,
              passRatePercent: 90,
              avgDurationMs: 1200,
              totalDurationMs: 2400,
            },
            coverage: { latestLinePercent: 85, latestBranchPercent: 75, latestFunctionPercent: 88, reportsCount: 1 },
            issues: {
              total: 2,
              openCount: 1,
              resolvedCount: 1,
              newIssuesCount: 2,
              confirmedCount: 1,
              aiPotentialCount: 1,
              bySeverity: { critical: 0, high: 1, medium: 1, low: 0, info: 0 },
              byCategory: [{ category: 'runtime', count: 2, severityHighPlus: 1 }],
            },
            performance: { runsCount: 1, avgP95LatencyMs: 145, avgThroughputRps: 25, regressionsDetected: 0 },
            security: { scansCount: 1, findingsCount: 1, blockedScansCount: 0, criticalFindingsCount: 0, latestRiskScore: 15 },
            trends: [{ date: '2026-12-31', totalRuns: 2, passedRuns: 1, failedRuns: 1, passRatePercent: 50 }],
            latestPrStatus: {
              id: 'pr-1',
              repositoryId: 'repo-1',
              prNumber: 42,
              branch: 'develop',
              headSha: 'abc1234',
              checkName: 'TesyPilot AI Tests',
              conclusion: 'success',
              testsPassed: 9,
              testsFailed: 1,
              testsSkipped: 0,
              coveragePercent: 85,
              completedAt: '2026-12-31T10:00:00.000Z',
            },
            recentPrStatuses: [],
            recentExecutions: [],
            hasData: true,
            generatedAt: '2026-12-31T10:00:00.000Z',
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <DashboardPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-sections-grid')).toBeInTheDocument();
    });
    expect(screen.getByTestId('dashboard-section-totals')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-pass-rate')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-duration')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-coverage')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-issues')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-severity')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-categories')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-trends')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-latest-pr')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-recent-prs')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-performance')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-section-security')).toBeInTheDocument();
  });
});
