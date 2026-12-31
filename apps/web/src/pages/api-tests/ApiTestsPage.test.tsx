import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiTestsPage } from './ApiTestsPage';

const mockUser = {
  id: 'u-1',
  email: 'qa@example.com',
  name: 'QA Engineer',
  avatarUrl: null,
  githubConnected: false,
  createdAt: new Date().toISOString(),
};

describe('ApiTestsPage (T093)', () => {
  it('shows sign-in CTA when unauthenticated', () => {
    render(
      <ApiTestsPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(screen.getByTestId('module-page-api-testing')).toBeInTheDocument();
    expect(screen.getByTestId('api-tests-signin-cta')).toBeInTheDocument();
  });

  it('runs API tests and renders report metrics and endpoint results', async () => {
    const sampleRun = {
      id: 'run-12345678',
      runId: 'run-12345678',
      organizationId: 'org-1',
      repositoryId: 'repo-1',
      sourceType: 'openapi',
      baseUrl: 'https://api.example.com',
      status: 'completed',
      slaThresholdMs: 500,
      endpoints: [{ method: 'GET', path: '/users', requiresAuth: true }],
      results: [
        {
          method: 'GET',
          path: '/users',
          status: 'passed',
          expectedStatus: 200,
          actualStatus: 200,
          durationMs: 42,
          checks: [
            {
              category: 'status',
              name: 'HTTP status code',
              passed: true,
              expected: '200',
              actual: '200',
              message: 'ok',
            },
          ],
          passedCount: 1,
          failedCount: 0,
        },
      ],
      report: {
        generatedAt: new Date().toISOString(),
        endpointsTotal: 1,
        endpointsPassed: 1,
        endpointsFailed: 0,
        checksTotal: 1,
        checksPassed: 1,
        checksFailed: 0,
        passRatePercent: 100,
        responseTime: {
          minMs: 42,
          maxMs: 42,
          avgMs: 42,
          p50Ms: 42,
          p95Ms: 42,
          p99Ms: 42,
          totalDurationMs: 42,
          slaThresholdMs: 500,
          slaBreaches: 0,
          slowestEndpoint: 'GET /users',
        },
        categoryBreakdown: [{ category: 'status', total: 1, passed: 1, failed: 0 }],
      },
      summary: {
        endpointsTotal: 1,
        endpointsPassed: 1,
        endpointsFailed: 0,
        checksTotal: 1,
        checksPassed: 1,
        checksFailed: 0,
        passRatePercent: 100,
        avgLatencyMs: 42,
        p95LatencyMs: 42,
        slaBreaches: 0,
      },
      createdAt: new Date().toISOString(),
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/v1/orgs') {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Acme', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/orgs/org-1/repositories') {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'acme/api' }] }),
          { status: 200 },
        );
      }
      if (url === '/api/v1/repositories/repo-1/api-tests' && init?.method === 'POST') {
        return new Response(JSON.stringify(sampleRun), { status: 201 });
      }
      if (url === '/api/v1/repositories/repo-1/api-tests') {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', runs: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    render(
      <ApiTestsPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('run-api-tests-button')).toBeEnabled();
    });

    fireEvent.click(screen.getByTestId('run-api-tests-button'));

    await waitFor(() => {
      expect(screen.getByTestId('api-tests-report-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('api-tests-results-list')).toHaveTextContent('GET /users');
    expect(screen.getByTestId('api-tests-metrics')).toHaveTextContent('100%');
    expect(screen.getByTestId('api-tests-metrics')).toHaveTextContent('42 ms');

    fetchMock.mockRestore();
  });
});
