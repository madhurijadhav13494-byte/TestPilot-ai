import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PerformancePage } from './PerformancePage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('PerformancePage (T113)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state', () => {
    render(
      <PerformancePage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(screen.getByTestId('module-page-performance')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Performance' })).toBeInTheDocument();
    expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
  });

  it('runs a k6 performance test and displays the report card', async () => {
    const runPayload = {
      id: 'perf-1',
      runId: 'perf-1',
      repositoryId: 'repo-1',
      baselineRunId: null,
      tool: 'k6',
      scenarioName: 'Baseline API Load',
      targetUrl: 'https://staging.example.com/api/health',
      branch: 'main',
      status: 'completed',
      environment: 'controlled-k6-sandbox',
      limits: {
        virtualUsers: 25,
        spawnRate: 2,
        durationSeconds: 30,
        timeoutSeconds: 60,
        maxMemoryMb: 512,
        maxCpus: 1,
        maxRequestsPerSecond: 100,
      },
      command: ['k6', 'run'],
      metrics: {
        responseTime: { minMs: 42, avgMs: 83.6, p50Ms: 74, p90Ms: 145, p95Ms: 145, p99Ms: 145, maxMs: 145 },
        load: { totalRequests: 750, failedRequests: 0, durationSeconds: 30, concurrency: 25, peakConcurrency: 25, throughputRps: 25, errorRatePercent: 0 },
        resourceUsage: { cpuPercent: 38.4, memoryMb: 196, peakMemoryMb: 196, networkInKb: 0, networkOutKb: 0 },
        samplesCount: 7,
        measuredAt: '2026-12-31T10:00:00.000Z',
      },
      comparison: null,
      report: {
        status: 'passed',
        headline: 'Passed: p95 145ms, 25 req/s, 0% errors.',
        breaches: [],
        recommendations: ['All within limits.'],
      },
      createdAt: '2026-12-31T10:00:00.000Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/performance-tests') && init?.method === 'POST') {
        return new Response(JSON.stringify(runPayload), { status: 201 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/performance-tests')) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', runs: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <PerformancePage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('run-performance-button')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('run-performance-button'));
    await waitFor(() => {
      expect(screen.getByTestId('performance-report-card')).toBeInTheDocument();
      expect(screen.getByTestId('performance-report-headline')).toHaveTextContent('Passed: p95 145ms');
    });
  });
});
