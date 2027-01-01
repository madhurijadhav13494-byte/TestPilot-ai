import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoveragePage } from './CoveragePage';

const mockUser = {
  id: 'user-1',
  email: 'qa@example.com',
  name: 'QA Engineer',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const mockCoverage = {
  repositoryId: 'repo-1',
  latest: {
    id: 'cov-1',
    reportId: 'cov-1',
    repositoryId: 'repo-1',
    executionId: 'exec-1',
    adapter: 'vitest-coverage',
    commitSha: 'abc123',
    branch: 'main',
    metrics: {
      line: { total: 10, covered: 8, percent: 80 },
      branch: { total: 4, covered: 3, percent: 75 },
      function: { total: 2, covered: 2, percent: 100 },
      module: { total: 1, covered: 1, percent: 100 },
      overallPercent: 84.5,
    },
    modules: [
      {
        module: 'src/cart',
        filesCount: 2,
        line: { total: 10, covered: 8, percent: 80 },
        branch: { total: 4, covered: 3, percent: 75 },
        function: { total: 2, covered: 2, percent: 100 },
        uncoveredLinesCount: 2,
      },
    ],
    uncoveredCode: [
      {
        filePath: 'src/cart.ts',
        module: 'src',
        uncoveredLineRanges: ['12-13'],
        uncoveredFunctions: ['applyCoupon'],
        missingCount: 2,
        risk: 'medium',
      },
    ],
    comparison: {
      previousReportId: 'cov-0',
      previousCommitSha: '000prev',
      currentCommitSha: 'abc123',
      previousCreatedAt: '2025-12-31T00:00:00.000Z',
      lineDeltaPercent: 10,
      branchDeltaPercent: 5,
      functionDeltaPercent: 0,
      moduleDeltaPercent: 10,
      overallDeltaPercent: 6.5,
      direction: 'improved',
      improvedModules: [{ module: 'src/cart', deltaPercent: 10 }],
      regressedModules: [{ module: 'src/auth', deltaPercent: -5 }],
    },
    scorecard: {
      overallScore: 86,
      grade: 'B',
      coverageIsSoleMeasure: false,
      disclaimer:
        'Coverage is never used as the sole measure of software quality.',
      signals: [
        { id: 'line_coverage', label: 'Line Coverage', value: 80, unit: '%', weight: 0.2, status: 'strong', detail: '8/10' },
        { id: 'test_pass_rate', label: 'Test Execution Pass Rate', value: 92, unit: '%', weight: 0.3, status: 'warning', detail: '92%' },
      ],
      recommendations: ['Triage failing tests immediately — execution pass rate is 92%.'],
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  trends: [
    {
      reportId: 'cov-0',
      executionId: 'exec-0',
      commitSha: '000prev',
      branch: 'main',
      adapter: 'coverage-py',
      linePercent: 70,
      branchPercent: 70,
      functionPercent: 100,
      modulePercent: 90,
      overallScore: 80,
      grade: 'B',
      createdAt: '2025-12-31T00:00:00.000Z',
    },
    {
      reportId: 'cov-1',
      executionId: 'exec-1',
      commitSha: 'abc123',
      branch: 'main',
      adapter: 'vitest-coverage',
      linePercent: 80,
      branchPercent: 75,
      functionPercent: 100,
      modulePercent: 100,
      overallScore: 86,
      grade: 'B',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  comparison: {
    previousReportId: 'cov-0',
    previousCommitSha: '000prev',
    currentCommitSha: 'abc123',
    previousCreatedAt: '2025-12-31T00:00:00.000Z',
    lineDeltaPercent: 10,
    branchDeltaPercent: 5,
    functionDeltaPercent: 0,
    moduleDeltaPercent: 10,
    overallDeltaPercent: 6.5,
    direction: 'improved',
    improvedModules: [{ module: 'src/cart', deltaPercent: 10 }],
    regressedModules: [{ module: 'src/auth', deltaPercent: -5 }],
  },
  scorecard: {
    overallScore: 86,
    grade: 'B',
    coverageIsSoleMeasure: false,
    disclaimer: 'Coverage is never used as the sole measure of software quality.',
    signals: [
      { id: 'line_coverage', label: 'Line Coverage', value: 80, unit: '%', weight: 0.2, status: 'strong', detail: '8/10' },
      { id: 'test_pass_rate', label: 'Test Execution Pass Rate', value: 92, unit: '%', weight: 0.3, status: 'warning', detail: '92%' },
    ],
    recommendations: ['Triage failing tests immediately — execution pass rate is 92%.'],
  },
  reports: [
    {
      id: 'cov-1',
      reportId: 'cov-1',
      repositoryId: 'repo-1',
      executionId: 'exec-1',
      adapter: 'vitest-coverage',
      commitSha: 'abc123',
      branch: 'main',
      metrics: {
        line: { total: 10, covered: 8, percent: 80 },
        branch: { total: 4, covered: 3, percent: 75 },
        function: { total: 2, covered: 2, percent: 100 },
        module: { total: 1, covered: 1, percent: 100 },
        overallPercent: 84.5,
      },
      modules: [],
      uncoveredCode: [],
      comparison: null,
      scorecard: {
        overallScore: 86,
        grade: 'B',
        coverageIsSoleMeasure: false,
        disclaimer: 'Coverage is never used as the sole measure of software quality.',
        signals: [],
        recommendations: [],
      },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
};

describe('CoveragePage (T103)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/executions')) {
          return new Response(JSON.stringify({ repositoryId: 'repo-1', executions: [] }), { status: 200 });
        }
        if (url.includes('/coverage')) {
          return new Response(JSON.stringify(mockCoverage), { status: 200 });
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

  it('renders multi-signal scorecard and explicitly states coverage is not the sole measure', async () => {
    render(
      <CoveragePage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={() => undefined}
        onNavigateRegister={() => undefined}
        onNavigateHome={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('coverage-scorecard-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('coverage-disclaimer')).toHaveTextContent(
      'never used as the sole measure',
    );
    expect(screen.getByTestId('coverage-recommendations-list')).toHaveTextContent(
      'execution pass rate is 92%',
    );
    expect(screen.getByTestId('coverage-comparison-card')).toBeInTheDocument();
    expect(screen.getByTestId('coverage-comparison-direction')).toHaveTextContent('improved');
    expect(screen.getByTestId('coverage-improved-modules')).toHaveTextContent('src/cart');
    expect(screen.getByTestId('coverage-regressed-modules')).toHaveTextContent('src/auth');
    expect(screen.getByTestId('coverage-uncovered-list')).toHaveTextContent('src/cart.ts');
    expect(screen.getByTestId('coverage-uncovered-list')).toHaveTextContent('applyCoupon');
    expect(screen.getByTestId('coverage-modules-card')).toHaveTextContent('src/cart');
    expect(screen.getByTestId('coverage-trends-card')).toHaveTextContent('000prev');
    expect(screen.getByTestId('coverage-trends-card')).toHaveTextContent('abc123');
    expect(screen.getByTestId('coverage-reports-card')).toHaveTextContent('abc123');
  });
});
