import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RepairPage } from './RepairPage';

const mockUser = {
  id: 'user-1',
  email: 'qa@example.com',
  name: 'QA Engineer',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const mockRepair = {
  id: 'repair-1',
  repairId: 'repair-1',
  repositoryId: 'repo-1',
  executionId: 'exec-1',
  testId: 'test_checkout',
  testName: 'test_checkout',
  filePath: 'tests/test_checkout.py',
  lineNumber: 18,
  classification: 'broken_test' as const,
  confidence: 0.88,
  status: 'proposed' as const,
  mergeStatus: 'never_auto_merged' as const,
  autoMerge: false as const,
  diagnosis: {
    summary: 'broken test detected in "test_checkout"',
    errorType: 'AssertionError',
    rootCause: 'Assumed stale selector',
    expectedValue: '100',
    actualValue: '95',
    filePath: 'tests/test_checkout.py',
    lineNumber: 18,
    sourceExcerpt: null,
    classification: 'broken_test' as const,
    rationale: 'Evidence points to a stale selector inside the test.',
    confidence: 0.88,
    recommendedAction: 'Review the patch diff and approve for re-run.',
  },
  evidence: [{ type: 'assertion', summary: 'Expected 100 got 95' }],
  incorrectAssumptions: [
    { kind: 'stale_selector', summary: 'Stale selector assumption', detail: 'Use data-testid', confidence: 0.88 },
  ],
  patchDiff: '--- a/tests/test_checkout.py\n+++ b/tests/test_checkout.py\n-expect(100)\n+expect(95)',
  decisionNote: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('RepairPage (T108)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/repairs/repair-1/approve') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({ ...mockRepair, status: 'approved_pending_rerun', mergeStatus: 'review_required' }),
            { status: 200 },
          );
        }
        if (url.includes('/repairs')) {
          return new Response(JSON.stringify({ repositoryId: 'repo-1', repairs: [mockRepair] }), { status: 200 });
        }
        if (url.includes('/executions')) {
          return new Response(JSON.stringify({ repositoryId: 'repo-1', executions: [] }), { status: 200 });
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

  it('displays diagnosis, patch diff, and approves a repair without auto-merge', async () => {
    render(
      <RepairPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={() => undefined}
        onNavigateRegister={() => undefined}
        onNavigateHome={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('repair-detail-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('repair-classification-badge')).toHaveTextContent('broken_test');
    expect(screen.getByTestId('repair-patch-diff')).toHaveTextContent('+++ b/tests/test_checkout.py');

    fireEvent.click(screen.getByTestId('approve-repair-button'));

    await waitFor(() => {
      expect(screen.getByTestId('repair-status-badge')).toHaveTextContent('approved_pending_rerun');
    });
  });
});
