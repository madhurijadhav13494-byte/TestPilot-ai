import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RepositoriesPage } from './RepositoriesPage';
import { RepositoryEventsPage } from './events/RepositoryEventsPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('RepositoriesPage & RepositoryEventsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated empty state with sign-in CTA', () => {
    render(
      <RepositoriesPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateOrganizations={vi.fn()}
        onOpenRepoEvents={vi.fn()}
      />,
    );

    expect(screen.getByTestId('module-page-repositories')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Repositories' })).toBeInTheDocument();
    expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
    expect(screen.getByTestId('repos-signin-cta')).toBeInTheDocument();
  });

  it('renders GitHub install card, connects a repo, updates branches, and opens events', async () => {
    const onOpenRepoEvents = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({
            organizations: [
              {
                orgId: 'org-1',
                id: 'org-1',
                name: 'Alpha Org',
                slug: 'alpha-org',
                role: 'admin',
                plan: 'free',
                memberCount: 1,
                createdAt: '2026-12-01T00:00:00.000Z',
                updatedAt: '2026-12-01T00:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/installations/github/permissions')) {
        return new Response(
          JSON.stringify({
            principle: 'least_privilege',
            documentPath: 'apps/api/src/github/permissions.md',
            repositoryPermissions: [
              { name: 'metadata', level: 'read', reason: 'repo metadata' },
              { name: 'contents', level: 'read', reason: 'source read' },
            ],
            permissionsMap: { metadata: 'read', contents: 'read' },
            excludedPermissions: ['contents:write'],
            oauthFallbackScopes: ['read:org'],
            webhookEvents: ['push', 'pull_request'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/installations/github')) {
        return new Response(
          JSON.stringify({
            configured: true,
            mode: 'github_app',
            organizationId: 'org-1',
            installUrl: 'https://github.com/apps/teatpilot/installations/new?state=abc',
            callbackUrl: '/api/v1/installations/github',
            state: 'abc',
            installations: [],
            message: 'GitHub App installation flow is ready.',
          }),
          { status: 200 },
        );
      }
      if (
        url.endsWith('/api/v1/orgs/org-1/repositories') &&
        (!init?.method || init.method === 'GET')
      ) {
        return new Response(JSON.stringify({ organizationId: 'org-1', repositories: [] }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'repo-1',
            repositoryId: 'repo-1',
            organizationId: 'org-1',
            installationId: null,
            githubRepoId: null,
            owner: 'acme',
            name: 'web',
            fullName: 'acme/web',
            defaultBranch: 'main',
            selectedBranches: ['main', 'develop'],
            isSelected: true,
            isPrivate: true,
            syncStatus: 'pending',
            syncError: null,
            lastSyncedAt: null,
            createdAt: '2026-12-31T10:00:00.000Z',
            updatedAt: '2026-12-31T10:00:00.000Z',
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
    });

    render(
      <RepositoriesPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateOrganizations={vi.fn()}
        onOpenRepoEvents={onOpenRepoEvents}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('github-install-card')).toBeInTheDocument();
      expect(screen.getByTestId('github-install-button')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('repo-full-name-input'), {
      target: { value: 'acme/web' },
    });
    fireEvent.change(screen.getByTestId('repo-branches-input'), {
      target: { value: 'main, develop' },
    });
    fireEvent.click(screen.getByTestId('connect-repo-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('repo-row-repo-1')).toBeInTheDocument();
      expect(screen.getByTestId('repo-sync-status-repo-1')).toHaveTextContent('pending');
    });

    fireEvent.click(screen.getByTestId('repo-events-button-repo-1'));
    expect(onOpenRepoEvents).toHaveBeenCalledWith('repo-1');
  });

  it('renders RepositoryEventsPage with commits, branch, and changed files', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          repository: {
            id: 'repo-1',
            organizationId: 'org-1',
            fullName: 'acme/web',
            defaultBranch: 'main',
            selectedBranches: ['main'],
            syncStatus: 'synced',
            lastSyncedAt: '2026-12-31T10:00:00.000Z',
          },
          events: [
            {
              id: 'ev-1',
              organizationId: 'org-1',
              repositoryId: 'repo-1',
              deliveryId: 'del-123',
              eventType: 'push',
              action: null,
              branch: 'main',
              commitSha: 'abcdef1234567',
              commitMessage: 'feat: add billing page',
              authorName: 'Alice',
              prNumber: null,
              prTitle: null,
              changedFiles: ['src/billing.ts', 'src/billing.spec.ts'],
              commits: [],
              receivedAt: '2026-12-31T10:00:00.000Z',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    render(
      <RepositoryEventsPage
        repositoryId="repo-1"
        currentUser={mockUser}
        onBack={vi.fn()}
        onNavigateLogin={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('repo-events-list')).toBeInTheDocument();
      expect(screen.getByTestId('events-repo-sync-status')).toHaveTextContent('synced');
      expect(screen.getByTestId('event-changed-files-ev-1')).toHaveTextContent('src/billing.ts');
      expect(screen.getByText('del-123')).toBeInTheDocument();
    });
  });
});
