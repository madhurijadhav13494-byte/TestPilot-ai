import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GenerationPage } from './GenerationPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('GenerationPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state with required test ids and heading', () => {
    render(
      <GenerationPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(screen.getByTestId('module-page-test-generation')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Test Generation' })).toBeInTheDocument();
    expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
  });

  it('generates tests, displays validation status and assertion basis, and allows approval', async () => {
    const generatedPayload = {
      id: 'gen-1',
      generationId: 'gen-1',
      organizationId: 'org-1',
      repositoryId: 'repo-1',
      analysisId: 'an-1',
      categories: ['unit', 'api'],
      framework: 'vitest',
      language: 'TypeScript',
      status: 'validated',
      validationStatus: 'valid',
      validationIssues: [],
      assertionBasisRecords: [
        {
          testId: 'tc-1',
          category: 'api',
          targetSymbol: 'GET /users',
          assertionBasis: 'NestJS endpoint GET /users defined at src/users.ts:4',
          oracleSources: ['requirement', 'existing_behavior', 'independent_oracle'],
          checks: [
            {
              source: 'existing_behavior',
              passed: true,
              evidence: 'NestJS endpoint GET /users at src/users.ts:4',
            },
            {
              source: 'requirement',
              passed: true,
              evidence: 'FR-019: GET /users returns user list',
            },
            {
              source: 'independent_oracle',
              passed: true,
              evidence: 'Non-tautological vitest assertion references GET /users.',
            },
          ],
          confidence: 'high',
          isIndependent: true,
          isTautological: false,
          valid: true,
          warnings: [],
        },
      ],
      conventionsUsed: {
        primaryLanguage: 'TypeScript',
        framework: 'vitest',
        quoteStyle: 'single',
        importStyle: 'esm',
        testFileSuffix: '.spec.ts',
        assertionLibrary: 'expect',
        reusedFromAnalysis: true,
      },
      generatedTests: [
        {
          id: 'tc-1',
          category: 'api',
          title: 'returns expected contract for GET /users',
          filePath: 'src/users.api.spec.ts',
          framework: 'vitest',
          language: 'TypeScript',
          targetSymbol: 'GET /users',
          assertionBasis: 'NestJS endpoint GET /users defined at src/users.ts:4',
          validationStatus: 'valid',
          validationIssues: [],
          reviewStatus: 'pending',
          code: "import { describe, expect, it } from 'vitest';\nit('ok', () => { expect(true).toBe(true); });",
        },
      ],
      createdAt: '2026-12-31T10:00:00.000Z',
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
        url.endsWith('/api/v1/repositories/repo-1/test-generations') &&
        (!init?.method || init.method === 'GET')
      ) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', generations: [] }), {
          status: 200,
        });
      }
      if (
        url.endsWith('/api/v1/repositories/repo-1/test-generations') &&
        init?.method === 'POST'
      ) {
        return new Response(JSON.stringify(generatedPayload), { status: 201 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/test-generations/gen-1/review')) {
        return new Response(
          JSON.stringify({
            ...generatedPayload,
            status: 'approved',
            generatedTests: [{ ...generatedPayload.generatedTests[0], reviewStatus: 'approved' }],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <GenerationPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('generate-tests-button')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('generate-tests-button'));

    await waitFor(() => {
      expect(screen.getByTestId('generation-review-card')).toBeInTheDocument();
      expect(screen.getByTestId('generation-validation-status')).toHaveTextContent('valid');
      expect(screen.getByTestId('assertion-basis-api')).toHaveTextContent('GET /users');
      expect(screen.getByTestId('assertion-oracle-panel-tc-1')).toHaveTextContent('independent');
      expect(screen.getByTestId('oracle-confidence-tc-1')).toHaveTextContent('oracle: high');
    });

    fireEvent.click(screen.getByTestId('generation-approve-all'));
    await waitFor(() => {
      expect(screen.getByTestId('generation-notice')).toHaveTextContent('approved');
    });
  });
});
