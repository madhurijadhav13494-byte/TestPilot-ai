import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthUser } from '../auth';
import { OrgMembersPage } from './members/OrgMembersPage';
import { OrganizationsPage } from './OrganizationsPage';

const alice: AuthUser = {
  id: 'user-alice',
  email: 'alice@example.com',
  name: 'Alice Admin',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

const sampleOrg = {
  orgId: '11111111-1111-4111-8111-111111111111',
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Acme QA',
  slug: 'acme-qa',
  role: 'admin' as const,
  plan: 'free' as const,
  memberCount: 2,
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

describe('OrganizationsPage and OrgMembersPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows empty state when signed-in user has no organizations and creates one', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/v1/orgs') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ organizations: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/orgs') && init?.method === 'POST') {
        return new Response(JSON.stringify(sampleOrg), { status: 201 });
      }
      if (url.endsWith('/api/v1/invitations/mine')) {
        return new Response(JSON.stringify({ invitations: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/auth/github/status')) {
        return new Response(
          JSON.stringify({
            configured: false,
            connected: false,
            githubId: null,
            avatarUrl: null,
            authorizePath: '/api/v1/auth/github',
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const onOpenOrgMembers = vi.fn();
    render(
      <OrganizationsPage
        currentUser={alice}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
        onOpenOrgMembers={onOpenOrgMembers}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('module-empty-state')).toBeInTheDocument();
      expect(screen.getByTestId('github-connect-link')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('org-name-input'), { target: { value: 'Acme QA' } });
    fireEvent.click(screen.getByTestId('create-org-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('orgs-list')).toBeInTheDocument();
      expect(screen.getByText('Acme QA')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId(`open-org-members-${sampleOrg.orgId}`));
    expect(onOpenOrgMembers).toHaveBeenCalledWith(sampleOrg.orgId);
  });

  it('shows error state when organizations fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(JSON.stringify({ message: 'Database unavailable' }), { status: 500 });
      }
      return new Response(JSON.stringify({ invitations: [] }), { status: 200 });
    });

    render(
      <OrganizationsPage
        currentUser={alice}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
        onOpenOrgMembers={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('module-page-organizations')).toHaveAttribute('data-state', 'error');
      expect(screen.getByTestId('orgs-error')).toHaveTextContent('Database unavailable');
    });
  });

  it('renders OrgMembersPage with role assignment, invite creation, and subscription plan update', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}`)) {
        return new Response(JSON.stringify(sampleOrg), { status: 200 });
      }
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}/members`) && !init?.method) {
        return new Response(
          JSON.stringify({
            organizationId: sampleOrg.orgId,
            members: [
              {
                membershipId: 'm-1',
                userId: alice.id,
                name: alice.name,
                email: alice.email,
                role: 'admin',
                avatarUrl: null,
                githubConnected: false,
                joinedAt: '2026-12-31T10:00:00.000Z',
              },
              {
                membershipId: 'm-2',
                userId: 'user-dev',
                name: 'Dev User',
                email: 'dev@example.com',
                role: 'developer',
                avatarUrl: null,
                githubConnected: true,
                joinedAt: '2026-12-31T10:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}/members/user-dev`) && init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({ orgId: sampleOrg.orgId, userId: 'user-dev', role: 'qa_engineer' }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}/invitations`) && !init?.method) {
        return new Response(JSON.stringify({ invitations: [] }), { status: 200 });
      }
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}/invitations`) && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            invitationId: 'inv-1',
            id: 'inv-1',
            organizationId: sampleOrg.orgId,
            email: 'new@example.com',
            role: 'viewer',
            status: 'pending',
            invitedBy: alice.id,
            token: 'one-time-invite-token-value',
            expiresAt: '2027-01-07T10:00:00.000Z',
            createdAt: '2026-12-31T10:00:00.000Z',
            updatedAt: '2026-12-31T10:00:00.000Z',
          }),
          { status: 201 },
        );
      }
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}/subscription`) && !init?.method) {
        return new Response(
          JSON.stringify({
            organizationId: sampleOrg.orgId,
            plan: 'free',
            status: 'active',
            billingDetails: {},
            availablePlans: [
              { id: 'free', name: 'Free', description: 'Free', monthlyPriceUsd: 0, includedSeats: 3, includedMinutes: 100 },
              { id: 'startup', name: 'Startup', description: 'Startup', monthlyPriceUsd: 49, includedSeats: 15, includedMinutes: 1500 },
            ],
            createdAt: null,
            updatedAt: null,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/api/v1/orgs/${sampleOrg.orgId}/subscription`) && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            organizationId: sampleOrg.orgId,
            plan: 'startup',
            status: 'active',
            billingDetails: {},
            availablePlans: [
              { id: 'free', name: 'Free', description: 'Free', monthlyPriceUsd: 0, includedSeats: 3, includedMinutes: 100 },
              { id: 'startup', name: 'Startup', description: 'Startup', monthlyPriceUsd: 49, includedSeats: 15, includedMinutes: 1500 },
            ],
            createdAt: null,
            updatedAt: null,
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <OrgMembersPage
        orgId={sampleOrg.orgId}
        currentUser={alice}
        onBack={vi.fn()}
        onNavigateLogin={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('members-table')).toBeInTheDocument();
      expect(screen.getByText('dev@example.com')).toBeInTheDocument();
    });

    // Role change
    fireEvent.change(screen.getByTestId('role-select-user-dev'), {
      target: { value: 'qa_engineer' },
    });
    await waitFor(() => {
      expect(screen.getByTestId('members-notice')).toHaveTextContent('QA Engineer');
    });

    // Send invite
    fireEvent.change(screen.getByTestId('invite-email-input'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.change(screen.getByTestId('invite-role-select'), { target: { value: 'viewer' } });
    fireEvent.click(screen.getByTestId('invite-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('created-invite-token')).toHaveTextContent(
        'one-time-invite-token-value',
      );
    });

    // Change subscription plan
    fireEvent.change(screen.getByTestId('subscription-plan-select'), {
      target: { value: 'startup' },
    });
    fireEvent.click(screen.getByTestId('subscription-save'));
    await waitFor(() => {
      expect(screen.getByTestId('subscription-plan')).toHaveTextContent('startup');
    });
  });
});
