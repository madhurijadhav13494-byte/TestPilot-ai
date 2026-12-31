import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RegressionPage } from './RegressionPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('RegressionPage (T076)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state with expected heading and test ids', () => {
    render(
      <RegressionPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(screen.getByTestId('module-page-regression')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Smart Regression' })).toBeInTheDocument();
    expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
  });

  it('runs smart selection, displays rationale and selected tests, and supports full-suite option', async () => {
    const smartPayload = {
      id: 'sel-1',
      selectionId: 'sel-1',
      organizationId: 'org-1',
      repositoryId: 'repo-1',
      analysisId: 'an-1',
      mode: 'smart',
      baseRef: 'main',
      headRef: 'develop',
      changedFiles: [{ path: 'src/auth/token.ts', status: 'modified', commits: ['bbb222'] }],
      changedFunctions: [
        {
          name: 'verifyToken',
          filePath: 'src/auth/token.ts',
          lineStart: 5,
          lineEnd: 25,
          kind: 'function',
          reason: 'Defined in changed file src/auth/token.ts',
        },
      ],
      selectedTests: [
        {
          id: 't-1',
          target: 'src/auth/auth.controller.spec.ts',
          name: 'Auth login contract',
          category: 'api',
          sourceType: 'saved_test',
          selected: true,
          selectionReason: 'Linked in knowledge graph 2 hop(s) from src/auth/token.ts.',
          dependencyPath: ['src/auth/token.ts', 'src/auth/auth.controller.spec.ts'],
          depth: 1,
          priorityScore: 85,
          tier: 'critical',
          rank: 1,
          reasons: ['Domain affinity match'],
        },
      ],
      fullSuiteTests: [
        {
          id: 't-1',
          target: 'src/auth/auth.controller.spec.ts',
          name: 'Auth login contract',
          category: 'api',
          sourceType: 'saved_test',
          selected: true,
          selectionReason: 'Linked in knowledge graph.',
          dependencyPath: [],
          depth: 1,
          priorityScore: 85,
          tier: 'critical',
          rank: 1,
          reasons: [],
        },
        {
          id: 't-2',
          target: 'src/ui/footer.spec.ts',
          name: 'Footer renders',
          category: 'unit',
          sourceType: 'saved_test',
          selected: false,
          selectionReason: 'Included in full-suite coverage.',
          dependencyPath: [],
          depth: null,
          priorityScore: 0,
          tier: 'low',
          rank: 2,
          reasons: [],
        },
      ],
      rationale: 'Smart mode selected 1 of 2 test(s) comparing develop against main.',
      summary: {
        changedFilesCount: 1,
        changedFunctionsCount: 1,
        impactedFilesCount: 2,
        selectedTestsCount: 1,
        fullSuiteCount: 2,
        skippedTestsCount: 1,
        estimatedSavingsPercent: 50,
        detectedDomains: ['auth'],
      },
      createdAt: '2026-12-31T10:00:00.000Z',
    };

    const fullPayload = {
      ...smartPayload,
      id: 'sel-2',
      selectionId: 'sel-2',
      mode: 'full',
      selectedTests: smartPayload.fullSuiteTests.map((t) => ({ ...t, selected: true })),
      rationale: 'Full-suite mode selected all 2 known test(s).',
      summary: {
        ...smartPayload.summary,
        selectedTestsCount: 2,
        skippedTestsCount: 0,
        estimatedSavingsPercent: 0,
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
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
      if (
        url.endsWith('/api/v1/repositories/repo-1/regression-selection') &&
        (!init?.method || init.method === 'GET')
      ) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', selections: [] }), {
          status: 200,
        });
      }
      if (
        url.endsWith('/api/v1/repositories/repo-1/regression-selection') &&
        init?.method === 'POST'
      ) {
        const body = JSON.parse(String(init.body ?? '{}')) as { mode?: string };
        return new Response(JSON.stringify(body.mode === 'full' ? fullPayload : smartPayload), {
          status: 201,
        });
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <RegressionPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('run-regression-selection-button')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('run-regression-selection-button'));

    await waitFor(() => {
      expect(screen.getByTestId('regression-results-card')).toBeInTheDocument();
      expect(screen.getByTestId('regression-rationale')).toHaveTextContent('Smart mode selected');
      expect(screen.getByTestId('regression-savings-badge')).toHaveTextContent('50%');
      expect(screen.getByTestId('regression-test-t-1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('regression-full-suite-button'));
    await waitFor(() => {
      expect(screen.getByTestId('regression-mode-badge')).toHaveTextContent('full mode');
      expect(screen.getByTestId('regression-test-t-2')).toBeInTheDocument();
    });
  });
});
