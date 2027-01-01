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
      expect(screen.getByTestId('performance-execution-plan')).toHaveTextContent('controlled-k6-sandbox');
      expect(screen.getByTestId('performance-metrics-grid')).toHaveTextContent('25 / peak 25');
    });
  });

  it('sends configurable Locust limits and compares two existing runs with a regression delta table', async () => {
    const baselineRun = {
      id: 'perf-base',
      runId: 'perf-base',
      repositoryId: 'repo-1',
      baselineRunId: null,
      tool: 'k6',
      scenarioName: 'Baseline k6',
      targetUrl: 'https://staging.example.com/api',
      branch: 'main',
      status: 'completed',
      environment: 'controlled-k6-sandbox',
      limits: {
        virtualUsers: 25,
        spawnRate: 5,
        durationSeconds: 30,
        timeoutSeconds: 60,
        maxMemoryMb: 512,
        maxCpus: 1,
        maxRequestsPerSecond: 100,
      },
      command: ['k6', 'run'],
      metrics: {
        responseTime: { minMs: 20, avgMs: 40, p50Ms: 35, p90Ms: 55, p95Ms: 60, p99Ms: 70, maxMs: 75 },
        load: { totalRequests: 300, failedRequests: 0, durationSeconds: 30, concurrency: 25, peakConcurrency: 25, throughputRps: 10, errorRatePercent: 0 },
        resourceUsage: { cpuPercent: 25, memoryMb: 120, peakMemoryMb: 130, networkInKb: 100, networkOutKb: 50 },
        samplesCount: 10,
        measuredAt: '2026-12-31T09:00:00.000Z',
      },
      comparison: null,
      report: {
        status: 'passed',
        headline: 'Passed: p95 60ms, 10 req/s, 0% errors.',
        breaches: [],
        recommendations: ['All within limits.'],
      },
      createdAt: '2026-12-31T09:00:00.000Z',
    };

    const candidateRun = {
      ...baselineRun,
      id: 'perf-cand',
      runId: 'perf-cand',
      baselineRunId: 'perf-base',
      tool: 'locust',
      scenarioName: 'Candidate Locust',
      environment: 'controlled-locust-sandbox',
      command: ['locust', '-f', 'performance/locustfile.py', '--headless'],
      metrics: {
        responseTime: { minMs: 60, avgMs: 120, p50Ms: 110, p90Ms: 180, p95Ms: 200, p99Ms: 240, maxMs: 250 },
        load: { totalRequests: 180, failedRequests: 9, durationSeconds: 30, concurrency: 25, peakConcurrency: 30, throughputRps: 6, errorRatePercent: 5 },
        resourceUsage: { cpuPercent: 60, memoryMb: 240, peakMemoryMb: 260, networkInKb: 200, networkOutKb: 90 },
        samplesCount: 10,
        measuredAt: '2026-12-31T10:00:00.000Z',
      },
      report: {
        status: 'failed',
        headline: 'Failed: error rate 5% exceeded 2% limit.',
        breaches: ['Error rate (5%) exceeded threshold (2%).'],
        recommendations: ['Check application error logs.'],
      },
      createdAt: '2026-12-31T10:00:00.000Z',
    };

    const comparePayload = {
      repositoryId: 'repo-1',
      baselineRun,
      candidateRun,
      comparison: {
        baselineRunId: 'perf-base',
        currentRunId: 'perf-cand',
        hasRegression: true,
        p95Latency: { baseline: 60, current: 200, delta: 140, deltaPercent: 233.33, regressed: true },
        avgLatency: { baseline: 40, current: 120, delta: 80, deltaPercent: 200, regressed: true },
        throughputRps: { baseline: 10, current: 6, delta: -4, deltaPercent: -40, regressed: true },
        errorRatePercent: { baseline: 0, current: 5, delta: 5, deltaPercent: 100, regressed: true },
        memoryMb: { baseline: 120, current: 240, delta: 120, deltaPercent: 100, regressed: true },
        cpuPercent: { baseline: 25, current: 60, delta: 35, deltaPercent: 140, regressed: true },
        verdict: 'regressed',
        findings: ['p95 latency regressed by 233.33% (60ms -> 200ms).'],
      },
      report: candidateRun.report,
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/performance-tests/compare') && init?.method === 'POST') {
        return new Response(JSON.stringify(comparePayload), { status: 200 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/performance-tests') && init?.method === 'POST') {
        return new Response(JSON.stringify(candidateRun), { status: 201 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/performance-tests')) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', runs: [candidateRun, baselineRun] }), { status: 200 });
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
      expect(screen.getByTestId('performance-compare-card')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('compare-performance-button'));
    await waitFor(() => {
      expect(screen.getByTestId('performance-explicit-comparison')).toHaveTextContent('regressed');
      expect(screen.getByTestId('performance-explicit-comparison-table')).toHaveTextContent('233.33%');
      expect(screen.getByTestId('performance-explicit-comparison-table')).toHaveTextContent('CPU Usage');
    });

    fireEvent.change(screen.getByTestId('performance-tool-select'), { target: { value: 'locust' } });
    fireEvent.change(screen.getByTestId('performance-spawn-rate-input'), { target: { value: '8' } });
    fireEvent.change(screen.getByTestId('performance-max-memory-input'), { target: { value: '1024' } });
    fireEvent.change(screen.getByTestId('performance-max-cpus-input'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('performance-max-rps-input'), { target: { value: '250' } });
    fireEvent.click(screen.getByTestId('run-performance-button'));

    await waitFor(() => {
      const postCall = fetchSpy.mock.calls.find(
        ([url, init]) => String(url).endsWith('/performance-tests') && init?.method === 'POST',
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(String(postCall?.[1]?.body));
      expect(body.tool).toBe('locust');
      expect(body.limits.spawnRate).toBe(8);
      expect(body.limits.maxMemoryMb).toBe(1024);
      expect(body.limits.maxCpus).toBe(2);
      expect(body.limits.maxRequestsPerSecond).toBe(250);
    });
  });
});
