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
    modules: [],
    uncoveredCode: [
      {
        filePath: 'src/cart.ts',
        module: 'src',
        uncoveredLineRanges: ['12-13'],
        uncoveredFunctions: [],
        missingCount: 2,
        risk: 'medium',
      },
    ],
    comparison: null,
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
      recommendations: [],
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  trends: [],
  comparison: null,
  scorecard: {
    overallScore: 86,
    grade: 'B',
    coverageIsSoleMeasure: false,
    disclaimer: 'Coverage is never used as the sole measure of software quality.',
    signals: [
      { id: 'line_coverage', label: 'Line Coverage', value: 80, unit: '%', weight: 0.2, status: 'strong', detail: '8/10' },
      { id: 'test_pass_rate', label: 'Test Execution Pass Rate', value: 92, unit: '%', weight: 0.3, status: 'warning', detail: '92%' },
    ],
    recommendations: [],
  },
  reports: [],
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
    expect(screen.getByTestId('coverage-uncovered-list')).toHaveTextContent('src/cart.ts');
  });
});
