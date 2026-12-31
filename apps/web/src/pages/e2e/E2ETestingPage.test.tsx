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
    screenshots: [{ id: 's-1', scenarioId: 'scn-1', browser: 'chromium', viewport: 'desktop', width: 1440, height: 900, label: 'Final', storageKey: 'k', fullPage: false }],
    consoleErrors: [],
    failedRequests: [],
    traces: [{ scenarioId: 'scn-1', browser: 'chromium', viewport: 'desktop', storageKey: 't', durationMs: 250, events: [] }],
    browserMatrix: [{ browser: 'chromium', total: 2, passed: 2, failed: 0, durationMs: 500 }],
    responsiveMatrix: [{ viewport: 'desktop', width: 1440, height: 900, total: 1, passed: 1, failed: 0 }],
  },
  summary: {
    scenariosTotal: 1,
    executionsTotal: 2,
    passed: 2,
    failed: 0,
    skipped: 0,
    passRatePercent: 100,
    totalDurationMs: 500,
    screenshotCount: 1,
    consoleErrorCount: 0,
    failedRequestCount: 0,
    traceCount: 1,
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

  it('runs E2E tests and renders scenarios, browser matrix, and artifacts', async () => {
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

    fireEvent.click(screen.getByTestId('run-e2e-tests-button'));

    await waitFor(() => {
      expect(screen.getByTestId('e2e-report-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('e2e-scenarios-list')).toHaveTextContent(
      'Authentication flow on /login',
    );
    expect(screen.getByTestId('e2e-browser-matrix')).toHaveTextContent('chromium');
    expect(screen.getByTestId('e2e-artifacts-panel')).toHaveTextContent('Screenshots');
  });
});
