import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DashboardPage } from './DashboardPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

const SECTION_IDS = [
  'dashboard-section-overview',
  'dashboard-section-repositories',
  'dashboard-section-executions',
  'dashboard-section-generated-tests',
  'dashboard-section-failed-tests',
  'dashboard-section-bug-reports',
  'dashboard-section-regression',
  'dashboard-section-coverage',
  'dashboard-section-performance',
  'dashboard-section-security',
  'dashboard-section-test-history',
  'dashboard-section-team-activity',
] as const;

const filledPayload = {
  organizationId: 'org-1',
  filters: {},
  repositories: [{ id: 'repo-1', fullName: 'alpha/api' }],
  repositoryItems: [
    {
      id: 'repo-1',
      fullName: 'alpha/api',
      defaultBranch: 'main',
      selectedBranches: ['main', 'develop'],
      syncStatus: 'synced',
      lastSyncedAt: '2026-12-31T09:55:00.000Z',
      executionsCount: 2,
      openIssuesCount: 1,
    },
  ],
  totals: {
    repositoriesCount: 1,
    executionsCount: 2,
    testsTotal: 10,
    testsPassed: 8,
    testsFailed: 1,
    testsSkipped: 1,
    passRatePercent: 80,
    avgDurationMs: 1200,
    totalDurationMs: 2400,
  },
  generatedTests: {
    runsCount: 1,
    totalCount: 1,
    approvedCount: 1,
    validCount: 1,
    items: [
      {
        id: 'gen-1:tc-1',
        generationId: 'gen-1',
        repositoryId: 'repo-1',
        category: 'unit',
        title: 'validates auth token',
        filePath: 'src/auth.spec.ts',
        framework: 'vitest',
        language: 'TypeScript',
        status: 'approved',
        validationStatus: 'valid',
        createdAt: '2026-12-31T09:00:00.000Z',
      },
    ],
  },
  failedTests: [
    {
      id: 'exec-2:0',
      executionId: 'exec-2',
      repositoryId: 'repo-1',
      branch: 'develop',
      commitSha: 'def5678',
      testName: 'test_login',
      file: 'tests/test_auth.py',
      errorMessage: 'assert 401 == 200',
      durationMs: 42,
      createdAt: '2026-12-31T10:00:00.000Z',
    },
  ],
  coverage: {
    latestLinePercent: 85,
    latestBranchPercent: 75,
    latestFunctionPercent: 88,
    reportsCount: 1,
    recentReports: [
      {
        id: 'cov-1',
        repositoryId: 'repo-1',
        executionId: 'exec-2',
        adapter: 'coverage-py',
        branch: 'develop',
        commitSha: 'def5678',
        linePercent: 85,
        branchPercent: 75,
        functionPercent: 88,
        createdAt: '2026-12-31T10:00:00.000Z',
      },
    ],
  },
  issues: {
    total: 2,
    openCount: 1,
    resolvedCount: 1,
    newIssuesCount: 2,
    confirmedCount: 1,
    aiPotentialCount: 1,
    bySeverity: { critical: 0, high: 1, medium: 1, low: 0, info: 0 },
    byCategory: [{ category: 'runtime', count: 2, severityHighPlus: 1 }],
    recentIssues: [
      {
        id: 'issue-1',
        repositoryId: 'repo-1',
        executionId: 'exec-2',
        title: 'Auth login failure',
        category: 'runtime',
        kind: 'confirmed_failure',
        severity: 'high',
        status: 'open',
        filePath: 'src/auth.ts',
        createdAt: '2026-12-31T10:00:00.000Z',
      },
    ],
  },
  regression: {
    runsCount: 1,
    smartRunsCount: 1,
    fullRunsCount: 0,
    items: [
      {
        id: 'reg-1',
        repositoryId: 'repo-1',
        mode: 'smart',
        baseRef: 'main',
        headRef: 'develop',
        selectedCount: 2,
        fullSuiteCount: 5,
        rationale: 'Impacted tests selected',
        createdAt: '2026-12-31T09:30:00.000Z',
      },
    ],
  },
  performance: {
    runsCount: 1,
    avgP95LatencyMs: 145,
    avgThroughputRps: 25,
    regressionsDetected: 0,
    recentRuns: [
      {
        id: 'perf-1',
        repositoryId: 'repo-1',
        tool: 'k6',
        scenarioName: 'checkout-load',
        branch: 'develop',
        commitSha: 'def5678',
        status: 'completed',
        p95LatencyMs: 145,
        throughputRps: 25,
        errorRatePercent: 0,
        hasRegression: false,
        createdAt: '2026-12-31T10:05:00.000Z',
      },
    ],
  },
  security: {
    scansCount: 1,
    findingsCount: 1,
    blockedScansCount: 0,
    criticalFindingsCount: 0,
    latestRiskScore: 15,
    recentFindings: [
      {
        id: 'sf-1',
        scanId: 'scan-1',
        repositoryId: 'repo-1',
        scanner: 'osv-scanner',
        category: 'dependency_vulnerability',
        severity: 'high',
        title: 'Lodash vulnerability',
        filePath: 'package.json',
        cveId: 'CVE-2021-23337',
        createdAt: '2026-12-31T10:10:00.000Z',
      },
    ],
  },
  testHistory: [
    {
      id: 'hist-1',
      executionId: 'exec-2',
      repositoryId: 'repo-1',
      eventType: 'failed',
      status: 'failed',
      actorType: 'worker',
      actorId: 'worker-1',
      message: '1 test failed',
      createdAt: '2026-12-31T10:00:02.000Z',
    },
  ],
  teamActivity: [
    {
      id: 'event:1',
      type: 'repository_event',
      title: 'push on develop',
      actor: 'Alice',
      detail: 'fix login',
      repositoryId: 'repo-1',
      timestamp: '2026-12-31T09:50:00.000Z',
    },
  ],
  trends: [
    {
      date: '2026-12-31',
      totalRuns: 2,
      passedRuns: 1,
      failedRuns: 1,
      passRatePercent: 50,
    },
  ],
  repositoryTrends: [
    {
      repositoryId: 'repo-1',
      fullName: 'alpha/api',
      totalRuns: 2,
      passedRuns: 1,
      failedRuns: 1,
      testsPassed: 8,
      testsFailed: 1,
      testsSkipped: 1,
      passRatePercent: 80,
      avgDurationMs: 1200,
      latestCoveragePercent: 85,
      openIssuesCount: 1,
      resolvedIssuesCount: 1,
      trendDirection: 'improving',
      latestPrNumber: 42,
      latestPrConclusion: 'success',
      points: [
        {
          date: '2026-12-30',
          totalRuns: 1,
          passedRuns: 0,
          failedRuns: 1,
          passRatePercent: 0,
        },
        {
          date: '2026-12-31',
          totalRuns: 1,
          passedRuns: 1,
          failedRuns: 0,
          passRatePercent: 100,
        },
      ],
    },
  ],
  latestPrStatus: {
    id: 'pr-1',
    repositoryId: 'repo-1',
    prNumber: 42,
    branch: 'develop',
    headSha: 'abc1234',
    checkName: 'TesyPilot AI Tests',
    conclusion: 'success',
    testsPassed: 8,
    testsFailed: 1,
    testsSkipped: 1,
    coveragePercent: 85,
    completedAt: '2026-12-31T10:00:00.000Z',
  },
  recentPrStatuses: [
    {
      id: 'pr-1',
      repositoryId: 'repo-1',
      prNumber: 42,
      branch: 'develop',
      headSha: 'abc1234',
      checkName: 'TesyPilot AI Tests',
      conclusion: 'success',
      testsPassed: 8,
      testsFailed: 1,
      testsSkipped: 1,
      coveragePercent: 85,
      completedAt: '2026-12-31T10:00:00.000Z',
    },
  ],
  recentExecutions: [
    {
      id: 'exec-2',
      repositoryId: 'repo-1',
      branch: 'develop',
      commitSha: 'def5678',
      framework: 'pytest',
      language: 'Python',
      status: 'failed',
      durationMs: 2400,
      createdAt: '2026-12-31T10:00:00.000Z',
    },
  ],
  hasData: true,
  generatedAt: '2026-12-31T10:00:00.000Z',
};

const emptyPayload = {
  ...filledPayload,
  repositoryItems: [],
  totals: {
    repositoriesCount: 0,
    executionsCount: 0,
    testsTotal: 0,
    testsPassed: 0,
    testsFailed: 0,
    testsSkipped: 0,
    passRatePercent: 0,
    avgDurationMs: 0,
    totalDurationMs: 0,
  },
  generatedTests: { runsCount: 0, totalCount: 0, approvedCount: 0, validCount: 0, items: [] },
  failedTests: [],
  coverage: {
    latestLinePercent: null,
    latestBranchPercent: null,
    latestFunctionPercent: null,
    reportsCount: 0,
    recentReports: [],
  },
  issues: {
    total: 0,
    openCount: 0,
    resolvedCount: 0,
    newIssuesCount: 0,
    confirmedCount: 0,
    aiPotentialCount: 0,
    bySeverity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    byCategory: [],
    recentIssues: [],
  },
  regression: { runsCount: 0, smartRunsCount: 0, fullRunsCount: 0, items: [] },
  performance: {
    runsCount: 0,
    avgP95LatencyMs: null,
    avgThroughputRps: null,
    regressionsDetected: 0,
    recentRuns: [],
  },
  security: {
    scansCount: 0,
    findingsCount: 0,
    blockedScansCount: 0,
    criticalFindingsCount: 0,
    latestRiskScore: null,
    recentFindings: [],
  },
  testHistory: [],
  teamActivity: [],
  trends: [],
  repositoryTrends: [],
  latestPrStatus: null,
  recentPrStatuses: [],
  recentExecutions: [],
  hasData: false,
};

function mockFetchForDashboard(handler: (url: string) => Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith('/api/v1/orgs')) {
      return new Response(
        JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
        { status: 200 },
      );
    }
    return handler(url);
  });
}

describe('DashboardPage (T078 / Stories 8.1-8.3)', () => {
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

  it('renders loading state across all twelve sections before data resolves', () => {
    mockFetchForDashboard(() => new Promise<Response>(() => {}));

    render(
      <DashboardPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    for (const id of SECTION_IDS) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-section-state', 'loading');
      expect(screen.getByTestId(`${id}-loading`)).toBeInTheDocument();
    }
  });

  it('renders filled state for all twelve sections and overview metrics', async () => {
    mockFetchForDashboard(async (url) => {
      if (url.includes('/api/v1/orgs/org-1/dashboard')) {
        return new Response(JSON.stringify(filledPayload), { status: 200 });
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
      expect(screen.getByTestId('dashboard-section-overview')).toHaveAttribute(
        'data-section-state',
        'filled',
      );
    });

    for (const id of SECTION_IDS) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-section-state', 'filled');
    }

    expect(screen.getByTestId('dashboard-section-totals')).toHaveTextContent('10 tests');
    expect(screen.getByTestId('dashboard-section-pass-rate')).toHaveTextContent(
      '8 passed · 1 failed · 1 skipped',
    );
    expect(screen.getByTestId('dashboard-section-duration')).toHaveTextContent('1200 ms');
    expect(screen.getByTestId('dashboard-overview-coverage')).toHaveTextContent('85%');
    expect(screen.getByTestId('dashboard-overview-issues')).toHaveTextContent('2 / 1');
    expect(screen.getByTestId('dashboard-overview-issues')).toHaveTextContent('Newly detected: 2');
    expect(screen.getByTestId('dashboard-overview-issues')).toHaveTextContent('Resolved: 1');
    expect(screen.getByTestId('dashboard-section-latest-pr')).toHaveTextContent('PR #42');
    expect(screen.getByTestId('dashboard-section-latest-pr')).toHaveTextContent(
      '8 passed · 1 failed · 1 skipped · 85% cov',
    );
    expect(screen.getByTestId('dashboard-section-trends')).toHaveTextContent('2026-12-31');
    expect(screen.getByTestId('dashboard-section-repository-trends')).toHaveTextContent('alpha/api');
    expect(screen.getByTestId('dashboard-section-repository-trends')).toHaveTextContent('Improving');
    expect(screen.getByTestId('dashboard-section-repository-trends')).toHaveTextContent('80%');
    expect(screen.getByTestId('dashboard-section-repository-trends')).toHaveTextContent('PR #42: success');
  });

  it('renders empty state for all twelve sections when organization has no activity', async () => {
    mockFetchForDashboard(async (url) => {
      if (url.includes('/api/v1/orgs/org-1/dashboard')) {
        return new Response(JSON.stringify(emptyPayload), { status: 200 });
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
      expect(screen.getByTestId('dashboard-section-overview')).toHaveAttribute(
        'data-section-state',
        'empty',
      );
    });

    for (const id of SECTION_IDS) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-section-state', 'empty');
      expect(screen.getByTestId(`${id}-empty`)).toBeInTheDocument();
    }
  });

  it('renders error state across all twelve sections and retries successfully', async () => {
    let shouldFail = true;
    mockFetchForDashboard(async (url) => {
      if (url.includes('/api/v1/orgs/org-1/dashboard')) {
        if (shouldFail) {
          return new Response(JSON.stringify({ message: 'Database unavailable' }), { status: 500 });
        }
        return new Response(JSON.stringify(filledPayload), { status: 200 });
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
      expect(screen.getByTestId('dashboard-section-overview')).toHaveAttribute(
        'data-section-state',
        'error',
      );
    });

    for (const id of SECTION_IDS) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-section-state', 'error');
      expect(screen.getByTestId(`${id}-error`)).toHaveTextContent('Database unavailable');
    }

    shouldFail = false;
    fireEvent.click(screen.getByTestId('dashboard-refresh-button'));

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-section-overview')).toHaveAttribute(
        'data-section-state',
        'filled',
      );
    });
  });

  it('applies repository, branch, commit, category, status, and date filters to API requests', async () => {
    const requestedUrls: string[] = [];
    mockFetchForDashboard(async (url) => {
      requestedUrls.push(url);
      if (url.includes('/api/v1/orgs/org-1/dashboard')) {
        return new Response(JSON.stringify(filledPayload), { status: 200 });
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
      expect(screen.getByTestId('dashboard-section-overview')).toHaveAttribute(
        'data-section-state',
        'filled',
      );
    });

    fireEvent.change(screen.getByTestId('dashboard-repo-filter'), {
      target: { value: 'repo-1' },
    });
    fireEvent.change(screen.getByTestId('dashboard-branch-filter'), {
      target: { value: 'develop' },
    });
    fireEvent.change(screen.getByTestId('dashboard-commit-filter'), {
      target: { value: 'def5678' },
    });
    fireEvent.change(screen.getByTestId('dashboard-category-filter'), {
      target: { value: 'runtime' },
    });
    fireEvent.change(screen.getByTestId('dashboard-status-filter'), {
      target: { value: 'failed' },
    });
    fireEvent.change(screen.getByTestId('dashboard-from-date-filter'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByTestId('dashboard-to-date-filter'), {
      target: { value: '2026-12-31' },
    });

    await waitFor(() => {
      const last = requestedUrls[requestedUrls.length - 1] ?? '';
      expect(last).toContain('repositoryId=repo-1');
      expect(last).toContain('branch=develop');
      expect(last).toContain('commit=def5678');
      expect(last).toContain('category=runtime');
      expect(last).toContain('status=failed');
      expect(last).toContain('fromDate=2026-12-01');
      expect(last).toContain('toDate=2026-12-31');
    });

    expect(screen.getByTestId('dashboard-active-filters')).toHaveTextContent('7 filters active');
    expect(screen.getByTestId('dashboard-active-filter-chips')).toBeInTheDocument();

    // Removing an individual chip updates the active count and request
    fireEvent.click(screen.getByTestId('dashboard-clear-filter-branch'));
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-active-filters')).toHaveTextContent('6 filters active');
      const last = requestedUrls[requestedUrls.length - 1] ?? '';
      expect(last).not.toContain('branch=');
      expect(last).toContain('commit=def5678');
    });

    // Inverted date range displays inline validation error without firing a bad request
    const requestsBeforeInvalid = requestedUrls.length;
    fireEvent.change(screen.getByTestId('dashboard-from-date-filter'), {
      target: { value: '2027-01-01' },
    });
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-filter-error')).toHaveTextContent(
        'From Date must be on or before To Date',
      );
    });
    expect(requestedUrls.length).toBe(requestsBeforeInvalid);

    fireEvent.click(screen.getByTestId('dashboard-clear-filters'));
    await waitFor(() => {
      expect(screen.queryByTestId('dashboard-active-filters')).not.toBeInTheDocument();
      expect(screen.queryByTestId('dashboard-filter-error')).not.toBeInTheDocument();
    });
  });

  it('populates branch, commit, and category datalist suggestions from filterOptions', async () => {
    mockFetchForDashboard(async (url) => {
      if (url.includes('/api/v1/orgs/org-1/dashboard')) {
        return new Response(
          JSON.stringify({
            ...filledPayload,
            filterOptions: {
              branches: ['main', 'release/v1'],
              commits: ['abc1234', 'def5678'],
              categories: ['custom-cat'],
              statuses: ['failed', 'completed'],
            },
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
      expect(screen.getByTestId('dashboard-section-overview')).toHaveAttribute(
        'data-section-state',
        'filled',
      );
    });

    const branchOptions = Array.from(
      document.querySelectorAll('#dashboard-branch-options option'),
    ).map((el) => el.getAttribute('value'));
    const commitOptions = Array.from(
      document.querySelectorAll('#dashboard-commit-options option'),
    ).map((el) => el.getAttribute('value'));
    const categoryOptions = Array.from(
      document.querySelectorAll('#dashboard-category-options option'),
    ).map((el) => el.getAttribute('value'));

    expect(branchOptions).toEqual(['main', 'release/v1']);
    expect(commitOptions).toEqual(['abc1234', 'def5678']);
    expect(categoryOptions).toContain('custom-cat');
  });
});
