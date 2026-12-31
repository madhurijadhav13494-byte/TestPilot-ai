import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { E2ETestingPage } from './E2ETestingPage';

const mockUser = {
  id: 'user-1',
  email: 'qa@example.com',
  name: 'QA Engineer',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const mockRun = {
  id: 'run-1',
  runId: 'run-1',
  repositoryId: 'repo-1',
  status: 'completed',
  browsers: ['chromium', 'firefox'],
  viewports: ['desktop', 'mobile'],
  scenarios: [
    {
      id: 'scn-1',
      title: 'Authentication flow on /login',
      category: 'auth',
      route: '/login',
      source: 'route',
      description: 'Auth flow',
      priority: 'critical',
      steps: [{ order: 1, action: 'goto', description: 'Open /login', target: '/login' }],
      assertions: ['Verify authenticated state'],
      playwrightCode: 'test("auth", async () => {});',
    },
  ],
  results: [],
  artifacts: {
    screenshots: [
      {
        id: 's-1',
        scenarioId: 'scn-1',
        browser: 'chromium',
        viewport: 'desktop',
        width: 1440,
        height: 900,
        label: 'Failure snapshot (desktop)',
        storageKey: 'e2e/run-1/screenshots/s-1.png',
        fullPage: true,
      },
    ],
    failureScreenshots: [
      {
        id: 's-1',
        scenarioId: 'scn-1',
        browser: 'chromium',
        viewport: 'desktop',
        width: 1440,
        height: 900,
        label: 'Failure snapshot (desktop)',
        storageKey: 'e2e/run-1/screenshots/s-1.png',
        fullPage: true,
      },
    ],
    consoleErrors: [
      {
        scenarioId: 'scn-1',
        browser: 'chromium',
        viewport: 'desktop',
        message: 'TypeError: Unexpected null',
        sourceUrl: '/login',
      },
    ],
    failedRequests: [
      {
        scenarioId: 'scn-1',
        browser: 'chromium',
        viewport: 'desktop',
        method: 'POST',
        url: '/api/v1/auth/login',
        statusCode: 500,
        failureText: 'Internal Server Error',
      },
    ],
    traces: [
      {
        scenarioId: 'scn-1',
        browser: 'chromium',
        viewport: 'desktop',
        storageKey: 'e2e/run-1/traces/s-1.zip',
        durationMs: 250,
        events: [],
      },
    ],
    failureTraces: [
      {
        scenarioId: 'scn-1',
        browser: 'chromium',
        viewport: 'desktop',
        storageKey: 'e2e/run-1/traces/s-1.zip',
        durationMs: 250,
        events: [],
      },
    ],
    browserMatrix: [
      { browser: 'chromium', total: 2, passed: 1, failed: 1, durationMs: 500, status: 'failed' },
    ],
    responsiveMatrix: [
      {
        viewport: 'desktop',
        width: 1440,
        height: 900,
        total: 1,
        passed: 0,
        failed: 1,
        status: 'failed',
        layoutValidated: true,
        horizontalOverflow: false,
      },
    ],
  },
  summary: {
    scenariosTotal: 1,
    executionsTotal: 2,
    passed: 1,
    failed: 1,
    skipped: 0,
    passRatePercent: 50,
    totalDurationMs: 500,
    screenshotCount: 1,
    failureScreenshotCount: 1,
    consoleErrorCount: 1,
    failedRequestCount: 1,
    traceCount: 1,
    failureTraceCount: 1,
    coveredCategories: ['auth'],
    missingCategories: ['navigation', 'form', 'button', 'user_journey'],
  },
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('E2ETestingPage (T098)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/e2e-tests') && init?.method === 'POST') {
          return new Response(JSON.stringify(mockRun), { status: 201 });
        }
        if (url.includes('/e2e-tests')) {
          return new Response(JSON.stringify({ repositoryId: 'repo-1', runs: [] }), { status: 200 });
        }
        if (url.includes('/repositories')) {
          return new Response(
            JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'acme/web', organizationId: 'org-1' }] }),
            { status: 200 },
          );
        }
        if (url.includes('/api/v1/orgs')) {
          return new Response(
            JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Acme', slug: 'acme', role: 'admin' }] }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 200 });
      }),
    );
  });

  it('runs E2E tests with acceptance criteria and behavior, rendering matrices and failure artifacts', async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <E2ETestingPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={() => undefined}
        onNavigateRegister={() => undefined}
        onNavigateHome={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('e2e-empty-state')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('e2e-acceptance-criteria-input'), {
      target: { value: 'User sees dashboard after login' },
    });
    fireEvent.change(screen.getByTestId('e2e-behaviors-input'), {
      target: { value: 'Logout redirect | /logout | Redirects to /login' },
    });
    fireEvent.click(screen.getByTestId('run-e2e-tests-button'));

    await waitFor(() => {
      expect(screen.getByTestId('e2e-report-card')).toBeInTheDocument();
    });

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).includes('/e2e-tests') && init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    const sentBody = JSON.parse(String(postCall?.[1]?.body)) as {
      acceptanceCriteria?: string[];
      behaviors?: Array<{ name: string; route: string; outcome: string }>;
    };
    expect(sentBody.acceptanceCriteria).toEqual(['User sees dashboard after login']);
    expect(sentBody.behaviors).toEqual([
      { name: 'Logout redirect', route: '/logout', outcome: 'Redirects to /login' },
    ]);

    expect(screen.getByTestId('e2e-scenarios-list')).toHaveTextContent(
      'Authentication flow on /login',
    );
    expect(screen.getByTestId('e2e-category-coverage')).toHaveTextContent('auth');
    expect(screen.getByTestId('e2e-browser-matrix')).toHaveTextContent('chromium');
    expect(screen.getByTestId('e2e-responsive-matrix')).toHaveTextContent('layout validated');
    expect(screen.getByTestId('e2e-artifacts-panel')).toHaveTextContent('Failure screenshots');
    expect(screen.getByTestId('e2e-failure-artifacts')).toHaveTextContent(
      'e2e/run-1/screenshots/s-1.png',
    );
    expect(screen.getByTestId('e2e-console-errors-list')).toHaveTextContent(
      'TypeError: Unexpected null',
    );
    expect(screen.getByTestId('e2e-failed-requests-list')).toHaveTextContent(
      'POST /api/v1/auth/login',
    );
  });
});
