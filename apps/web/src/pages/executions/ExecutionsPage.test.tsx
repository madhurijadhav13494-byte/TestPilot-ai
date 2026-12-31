import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ExecutionsPage } from './ExecutionsPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('ExecutionsPage (T063)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state', () => {
    render(
      <ExecutionsPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(screen.getByTestId('module-page-test-execution')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Test Execution' })).toBeInTheDocument();
    expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
  });

  it('renders empty state when repository has no executions and allows starting a run', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/repositories/repo-1/executions') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', executions: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/executions') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'exec-new',
            executionId: 'exec-new',
            organizationId: 'org-1',
            repositoryId: 'repo-1',
            analysisId: null,
            generationId: null,
            workerJobId: 'job-1',
            workerId: null,
            triggeredBy: 'user-1',
            branch: 'main',
            commitSha: null,
            language: 'typescript',
            framework: 'vitest',
            environment: 'node-22',
            dockerfilePath: 'workers/environments/node/Dockerfile',
            status: 'queued',
            testTargets: [],
            command: ['npm', 'test'],
            resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
            networkPolicy: 'none',
            timeoutMs: 300000,
            exitCode: null,
            summary: { total: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0, coveragePercent: null },
            testResults: [],
            logs: ['Queued execution'],
            stackTraces: [],
            error: null,
            startedAt: null,
            finishedAt: null,
            createdAt: '2026-12-31T10:00:00.000Z',
            updatedAt: '2026-12-31T10:00:00.000Z',
          }),
          { status: 201 },
        );
      }
      if (url.includes('/artifacts') || url.includes('/history')) {
        return new Response(JSON.stringify({ executionId: 'exec-new', artifacts: [], history: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <ExecutionsPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'No test executions yet' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('start-execution-button'));

    await waitFor(() => {
      expect(screen.getByTestId('execution-detail-card')).toBeInTheDocument();
      expect(screen.getByTestId('execution-logs-output')).toHaveTextContent('Queued execution');
    });
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('displays run detail, logs, stack traces, artifact preview, and history timeline', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/repositories/repo-1/executions')) {
        return new Response(
          JSON.stringify({
            repositoryId: 'repo-1',
            executions: [
              {
                id: 'exec-1',
                executionId: 'exec-1',
                organizationId: 'org-1',
                repositoryId: 'repo-1',
                analysisId: null,
                generationId: null,
                workerJobId: 'job-1',
                workerId: 'worker-1',
                triggeredBy: 'user-1',
                branch: 'main',
                commitSha: 'abcdef123456',
                language: 'typescript',
                framework: 'vitest',
                environment: 'node-22',
                dockerfilePath: 'workers/environments/node/Dockerfile',
                status: 'failed',
                testTargets: ['src/app.spec.ts'],
                command: ['npm', 'test'],
                resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
                networkPolicy: 'none',
                timeoutMs: 300000,
                exitCode: 1,
                summary: { total: 2, passed: 1, failed: 1, skipped: 0, durationMs: 320, coveragePercent: 80 },
                testResults: [],
                logs: ['Started vitest', '1 test failed'],
                stackTraces: [
                  {
                    testName: 'handles null input',
                    message: 'Cannot read property id',
                    file: 'src/app.spec.ts',
                    line: 19,
                    column: 5,
                    raw: 'TypeError: Cannot read property id\n  at src/app.spec.ts:19:5',
                  },
                ],
                error: '1 test failed',
                startedAt: '2026-12-31T10:00:00.000Z',
                finishedAt: '2026-12-31T10:00:01.000Z',
                createdAt: '2026-12-31T09:59:59.000Z',
                updatedAt: '2026-12-31T10:00:01.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/executions/exec-1/artifacts')) {
        return new Response(
          JSON.stringify({
            executionId: 'exec-1',
            artifacts: [
              {
                id: 'art-1',
                artifactId: 'art-1',
                executionId: 'exec-1',
                name: 'junit.xml',
                artifactType: 'junit',
                mimeType: 'application/xml',
                sizeBytes: 42,
                storageKey: 'executions/org-1/exec-1/junit.xml',
                contentText: '<testsuite name="app"/>',
                metadata: {},
                createdAt: '2026-12-31T10:00:01.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/executions/exec-1/artifacts/art-1')) {
        return new Response(
          JSON.stringify({
            id: 'art-1',
            artifactId: 'art-1',
            executionId: 'exec-1',
            name: 'junit.xml',
            artifactType: 'junit',
            mimeType: 'application/xml',
            sizeBytes: 42,
            storageKey: 'executions/org-1/exec-1/junit.xml',
            contentText: '<testsuite name="app"/>',
            metadata: {},
            createdAt: '2026-12-31T10:00:01.000Z',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/executions/exec-1/history')) {
        return new Response(
          JSON.stringify({
            executionId: 'exec-1',
            history: [
              {
                id: 'hist-1',
                historyId: 'hist-1',
                executionId: 'exec-1',
                eventType: 'failed',
                status: 'failed',
                actorType: 'worker',
                actorId: 'worker-1',
                message: 'Worker reported 1 failure',
                payload: {},
                createdAt: '2026-12-31T10:00:01.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <ExecutionsPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('execution-logs-output')).toHaveTextContent('Started vitest');
    });

    fireEvent.click(screen.getByTestId('execution-tab-stack-traces'));
    expect(screen.getByTestId('execution-stack-traces-list')).toHaveTextContent('handles null input');

    fireEvent.click(screen.getByTestId('execution-tab-artifacts'));
    await waitFor(() => {
      expect(screen.getByTestId('view-artifact-art-1')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('view-artifact-art-1'));
    await waitFor(() => {
      expect(screen.getByTestId('artifact-preview-content')).toHaveTextContent('<testsuite name="app"/>');
    });

    fireEvent.click(screen.getByTestId('execution-tab-history'));
    expect(screen.getByTestId('execution-history-list')).toHaveTextContent('Worker reported 1 failure');
  });

  it('renders error state when executions fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/repositories/repo-1/executions')) {
        return new Response(JSON.stringify({ message: 'Database unavailable' }), { status: 500 });
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <ExecutionsPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('executions-error')).toHaveTextContent('Database unavailable');
    });
  });
});
