import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IssuesPage } from './IssuesPage';

const mockUser = {
  id: 'user-1',
  email: 'qa@example.com',
  name: 'QA Engineer',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const mockIssues = [
  {
    id: 'issue-1',
    organizationId: 'org-1',
    repositoryId: 'repo-1',
    executionId: 'exec-1',
    title: 'Failed test: test_checkout',
    description: 'AssertionError: expected 100 got 95',
    source: 'runtime',
    category: 'assertion-failure',
    kind: 'confirmed_failure',
    severity: 'high',
    filePath: 'tests/test_checkout.py',
    lineStart: 18,
    lineEnd: 18,
    reproduction: 'Re-run pytest targeting tests/test_checkout.py',
    evidence: [
      {
        type: 'assertion',
        summary: 'expected 100 got 95',
        detail: 'File "tests/test_checkout.py", line 18',
      },
    ],
    remediation: 'Fix discount calculation.',
    confidence: 0.94,
    status: 'open',
    classificationRationale: 'Backed by runtime failure evidence.',
    metadata: {},
    createdBy: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'issue-2',
    organizationId: 'org-1',
    repositoryId: 'repo-1',
    executionId: 'exec-1',
    title: 'Potential null/undefined dereference',
    description: 'Non-null assertion may throw.',
    source: 'static',
    category: 'null-undefined',
    kind: 'ai_potential',
    severity: 'medium',
    filePath: 'src/cart.ts',
    lineStart: 12,
    lineEnd: 12,
    reproduction: 'Inspect src/cart.ts:12',
    evidence: [],
    remediation: 'Add optional chaining.',
    confidence: 0.72,
    status: 'open',
    classificationRationale: 'Static heuristic finding.',
    metadata: {},
    createdBy: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('IssuesPage (T070)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/orgs')) {
          return new Response(
            JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Org Alpha', slug: 'org-alpha', role: 'admin' }] }),
            { status: 200 },
          );
        }
        if (url.includes('/repositories?')) {
          return new Response(
            JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'org-alpha/app' }] }),
            { status: 200 },
          );
        }
        if (url.includes('/executions?')) {
          return new Response(
            JSON.stringify({
              repositoryId: 'repo-1',
              executions: [{ executionId: 'exec-1', id: 'exec-1', framework: 'pytest', status: 'failed' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes('/repositories/repo-1/executions')) {
          return new Response(
            JSON.stringify({
              repositoryId: 'repo-1',
              executions: [{ executionId: 'exec-1', id: 'exec-1', framework: 'pytest', status: 'failed' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/v1/issues/issue-1')) {
          return new Response(JSON.stringify(mockIssues[0]), { status: 200 });
        }
        if (url.includes('/api/v1/issues')) {
          const parsed = new URL(url, 'http://localhost');
          const sev = parsed.searchParams.get('severity');
          const kind = parsed.searchParams.get('kind');
          const file = parsed.searchParams.get('file');
          const filtered = mockIssues.filter((item) => {
            if (sev && item.severity !== sev) return false;
            if (kind && item.kind !== kind) return false;
            if (file && !item.filePath.toLowerCase().includes(file.toLowerCase())) return false;
            return true;
          });
          return new Response(JSON.stringify({ total: filtered.length, issues: filtered }), {
            status: 200,
          });
        }
        if (url.includes('/failure-analysis')) {
          return new Response(
            JSON.stringify({
              executionId: 'exec-1',
              repositoryId: 'repo-1',
              organizationId: 'org-1',
              analyzedAt: '2026-01-01T00:00:00.000Z',
              summary: { total: 2, confirmedFailures: 1, aiPotentialIssues: 1 },
              issues: mockIssues,
            }),
            { status: 201 },
          );
        }
        return new Response(JSON.stringify({}), { status: 404 });
      }),
    );
  });

  it('shows sign-in CTA when unauthenticated', () => {
    render(
      <IssuesPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(screen.getByTestId('issues-signin-cta')).toBeInTheDocument();
  });

  it('renders issues list, detail panel, and supports severity/kind/file filters', async () => {
    render(
      <IssuesPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('issues-list')).toBeInTheDocument();
      expect(screen.getByTestId('issue-detail-panel')).toBeInTheDocument();
    });

    expect(screen.getByTestId('issue-detail-title')).toHaveTextContent('Failed test: test_checkout');
    expect(screen.getByTestId('issue-detail-remediation')).toHaveTextContent('Fix discount calculation.');
    expect(screen.getByTestId('issue-detail-kind')).toHaveAttribute('data-finding-kind', 'confirmed_failure');
    expect(screen.getByTestId('issue-detail-kind')).toHaveClass('finding-badge--confirmed');
    expect(screen.getByTestId('issue-detail-confidence')).toHaveTextContent('Confidence: 94% (high)');
    expect(screen.getByTestId('issue-item-issue-1')).toHaveClass('finding-item--confirmed');
    expect(screen.getByTestId('issue-item-issue-2')).toHaveClass('finding-item--ai');
    expect(screen.getByTestId('issue-item-kind-issue-2')).toHaveClass('finding-badge--ai');
    expect(screen.getByTestId('issue-item-confidence-issue-2')).toHaveTextContent('72% (medium)');

    fireEvent.change(screen.getByTestId('issues-kind-filter'), {
      target: { value: 'ai_potential' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('issue-detail-title')).toHaveTextContent(
        'Potential null/undefined dereference',
      );
      expect(screen.getByTestId('issue-detail-kind')).toHaveAttribute('data-finding-kind', 'ai_potential');
      expect(screen.getByTestId('issue-detail-kind')).toHaveClass('finding-badge--ai');
      expect(screen.getByTestId('issue-detail-confidence')).toHaveTextContent('Confidence: 72% (medium)');
    });

    fireEvent.change(screen.getByTestId('issues-file-filter'), {
      target: { value: 'nonexistent.ts' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('issues-empty-state')).toBeInTheDocument();
    });
  });
});
