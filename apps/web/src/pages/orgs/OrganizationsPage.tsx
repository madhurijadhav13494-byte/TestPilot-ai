import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AuthUser } from '../auth';
import {
  acceptInvitationById,
  acceptInvitationByToken,
  createOrganization,
  disconnectGithubAccount,
  getGithubStatus,
  listMyInvitations,
  listOrganizations,
  OrgsApiError,
  ROLE_LABELS,
  type GithubStatusResponse,
  type InvitationSummary,
  type OrganizationSummary,
} from './orgsApi';

export interface OrganizationsPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
  onOpenOrgMembers: (orgId: string) => void;
  onUserUpdated?: () => void;
}

type ViewState = 'loading' | 'empty' | 'error' | 'filled';

export function OrganizationsPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
  onOpenOrgMembers,
  onUserUpdated,
}: OrganizationsPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [myInvitations, setMyInvitations] = useState<InvitationSummary[]>([]);
  const [githubStatus, setGithubStatus] = useState<GithubStatusResponse | null>(null);
  const [loadState, setLoadState] = useState<ViewState>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [inviteToken, setInviteToken] = useState('');
  const [isAcceptingToken, setIsAcceptingToken] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [isDisconnectingGithub, setIsDisconnectingGithub] = useState(false);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoadState('loading');
    setErrorMessage(null);
    try {
      const [orgs, invites, gh] = await Promise.all([
        listOrganizations(signal),
        listMyInvitations(signal).catch(() => [] as InvitationSummary[]),
        getGithubStatus(signal).catch(() => null),
      ]);
      setOrganizations(orgs);
      setMyInvitations(invites);
      setGithubStatus(gh);
      setLoadState(orgs.length > 0 ? 'filled' : 'empty');
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load organizations.');
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    if (sessionLoading) {
      setLoadState('loading');
      return;
    }
    if (!currentUser) {
      setOrganizations([]);
      setMyInvitations([]);
      setLoadState('empty');
      return;
    }

    const controller = new AbortController();
    void loadData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [currentUser, sessionLoading, loadData]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError(null);
    setNotice(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setCreateError('Organization name must be at least 2 characters.');
      return;
    }

    setIsCreating(true);
    try {
      const created = await createOrganization({
        name: trimmedName,
        ...(slug.trim() ? { slug: slug.trim() } : {}),
      });
      setOrganizations((prev) => [...prev, created]);
      setLoadState('filled');
      setName('');
      setSlug('');
      setNotice(`Created organization "${created.name}" and assigned you as Admin.`);
    } catch (err: unknown) {
      setCreateError(
        err instanceof OrgsApiError || err instanceof Error
          ? err.message
          : 'Unable to create organization.',
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleAcceptById = async (invite: InvitationSummary) => {
    setAcceptingId(invite.invitationId);
    setErrorMessage(null);
    setNotice(null);
    try {
      const accepted = await acceptInvitationById(invite.invitationId);
      setNotice(
        `Joined "${accepted.organizationName}" as ${ROLE_LABELS[accepted.role] ?? accepted.role}.`,
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setAcceptingId(null);
    }
  };

  const handleAcceptByToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = inviteToken.trim();
    if (!trimmed) {
      setErrorMessage('Paste an invitation token to accept it.');
      return;
    }

    setIsAcceptingToken(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const accepted = await acceptInvitationByToken(trimmed);
      setInviteToken('');
      setNotice(
        `Joined "${accepted.organizationName}" as ${ROLE_LABELS[accepted.role] ?? accepted.role}.`,
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setIsAcceptingToken(false);
    }
  };

  const handleDisconnectGithub = async () => {
    setIsDisconnectingGithub(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      await disconnectGithubAccount();
      setGithubStatus((prev) => (prev ? { ...prev, connected: false, githubId: null } : prev));
      setNotice('GitHub account disconnected.');
      onUserUpdated?.();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to disconnect GitHub account.');
    } finally {
      setIsDisconnectingGithub(false);
    }
  };

  const viewState: ViewState = !currentUser && !sessionLoading ? 'empty' : loadState;

  return (
    <section
      className="module-page"
      data-testid="module-page-organizations"
      data-state={viewState}
      aria-labelledby="organizations-heading"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module A</span>
          <span className="status-pill status-pill--ok">Tenant Isolated</span>
        </div>
        <h2 id="organizations-heading" className="module-page-title">
          Organizations
        </h2>
        <p className="module-page-description">
          Create tenant-isolated organizations, manage team members and roles, accept invitations,
          and connect your GitHub account.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="orgs-notice">
          <span>{notice}</span>
          <button
            type="button"
            className="auth-inline-toggle"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="orgs-error">
          <span>{errorMessage}</span>
          {currentUser && (
            <button
              type="button"
              className="auth-inline-toggle"
              onClick={() => void loadData()}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!currentUser && !sessionLoading ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to manage organizations</h3>
          <p className="feature-card-body">
            Create an account or sign in to create organizations, invite teammates, and configure
            role-based access control.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="orgs-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button
              type="button"
              className="cta-button cta-button--secondary"
              data-testid="orgs-register-cta"
              onClick={onNavigateRegister}
            >
              Create account
            </button>
            <a
              href="/"
              className="cta-button cta-button--secondary"
              data-testid="module-back-overview"
              onClick={(event) => {
                event.preventDefault();
                onNavigateHome();
              }}
            >
              Back to Overview
            </a>
          </div>
        </div>
      ) : (
        <>
          <div className="orgs-top-grid">
            <article className="status-card" data-testid="create-org-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">Create organization</h3>
                <span className="badge">Creator becomes Admin</span>
              </div>
              <form
                className="auth-form"
                onSubmit={(event) => void handleCreate(event)}
                noValidate
              >
                <div className="auth-field">
                  <label htmlFor="org-name-input" className="auth-label">
                    Organization name
                  </label>
                  <input
                    id="org-name-input"
                    type="text"
                    className="auth-input"
                    placeholder="Acme QA Engineering"
                    value={name}
                    disabled={isCreating}
                    data-testid="org-name-input"
                    onChange={(event) => {
                      setName(event.target.value);
                      if (createError) setCreateError(null);
                    }}
                  />
                </div>
                <div className="auth-field">
                  <label htmlFor="org-slug-input" className="auth-label">
                    Slug (optional)
                  </label>
                  <input
                    id="org-slug-input"
                    type="text"
                    className="auth-input"
                    placeholder="acme-qa-engineering"
                    value={slug}
                    disabled={isCreating}
                    data-testid="org-slug-input"
                    onChange={(event) => {
                      setSlug(event.target.value);
                      if (createError) setCreateError(null);
                    }}
                  />
                </div>
                {createError && (
                  <p className="auth-field-error" role="alert" data-testid="org-create-error">
                    {createError}
                  </p>
                )}
                <button
                  type="submit"
                  className="auth-submit"
                  disabled={isCreating}
                  data-testid="create-org-submit"
                >
                  {isCreating ? 'Creating...' : 'Create organization'}
                </button>
              </form>
            </article>

            <article className="status-card" data-testid="github-connection-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">GitHub Account</h3>
                <span
                  className={
                    githubStatus?.connected || currentUser?.githubConnected
                      ? 'status-pill status-pill--ok'
                      : 'status-pill status-pill--loading'
                  }
                  data-testid="github-connection-status"
                >
                  {githubStatus?.connected || currentUser?.githubConnected
                    ? 'Connected'
                    : 'Not connected'}
                </span>
              </div>
              <p className="feature-card-body">
                Connect your GitHub account via OAuth to sign in seamlessly and link repositories
                to your existing account without creating duplicate profiles.
              </p>
              {githubStatus && !githubStatus.configured && (
                <p className="status-timestamp" data-testid="github-oauth-unconfigured">
                  OAuth credentials (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET) are not configured on
                  this server.
                </p>
              )}
              <div className="hero-actions">
                {githubStatus?.connected || currentUser?.githubConnected ? (
                  <button
                    type="button"
                    className="refresh-button"
                    data-testid="github-disconnect-button"
                    disabled={isDisconnectingGithub}
                    onClick={() => void handleDisconnectGithub()}
                  >
                    {isDisconnectingGithub ? 'Disconnecting...' : 'Disconnect GitHub'}
                  </button>
                ) : (
                  <a
                    href="/api/v1/auth/github?redirect=/organizations"
                    className="cta-button cta-button--secondary"
                    data-testid="github-connect-link"
                  >
                    Connect GitHub
                  </a>
                )}
              </div>
            </article>
          </div>

          {(myInvitations.length > 0 || currentUser) && (
            <article className="status-card" data-testid="my-invitations-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">Pending invitations</h3>
                <span className="badge">{myInvitations.length} pending</span>
              </div>

              {myInvitations.length > 0 && (
                <ul className="org-list" data-testid="my-invitations-list">
                  {myInvitations.map((invite) => (
                    <li
                      key={invite.invitationId}
                      className="org-list-row"
                      data-testid={`my-invite-${invite.invitationId}`}
                    >
                      <div>
                        <strong>{invite.organizationName ?? invite.organizationId}</strong>
                        <p className="feature-card-body">
                          Role: {ROLE_LABELS[invite.role] ?? invite.role} · Expires{' '}
                          {new Date(invite.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="cta-button cta-button--primary"
                        disabled={acceptingId === invite.invitationId}
                        data-testid={`accept-invite-${invite.invitationId}`}
                        onClick={() => void handleAcceptById(invite)}
                      >
                        {acceptingId === invite.invitationId ? 'Joining...' : 'Accept'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <form
                className="inline-token-form"
                onSubmit={(event) => void handleAcceptByToken(event)}
              >
                <input
                  type="text"
                  className="auth-input"
                  placeholder="Or paste an invitation token"
                  aria-label="Invitation token"
                  value={inviteToken}
                  disabled={isAcceptingToken}
                  data-testid="accept-token-input"
                  onChange={(event) => setInviteToken(event.target.value)}
                />
                <button
                  type="submit"
                  className="refresh-button"
                  disabled={isAcceptingToken}
                  data-testid="accept-token-submit"
                >
                  {isAcceptingToken ? 'Accepting...' : 'Join with token'}
                </button>
              </form>
            </article>
          )}

          {loadState === 'loading' ? (
            <div className="module-empty-state" data-testid="orgs-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                <span className="auth-spinner" aria-hidden="true" />
                Loading organizations...
              </div>
            </div>
          ) : organizations.length === 0 ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No organizations yet</h3>
              <p className="feature-card-body">
                Create your first organization above to become its Admin, invite teammates with
                roles, and manage your subscription plan.
              </p>
              <a
                href="/"
                className="cta-button cta-button--secondary"
                data-testid="module-back-overview"
                onClick={(event) => {
                  event.preventDefault();
                  onNavigateHome();
                }}
              >
                Back to Overview
              </a>
            </div>
          ) : (
            <div className="module-grid" data-testid="orgs-list">
              {organizations.map((org) => (
                <article
                  key={org.orgId}
                  className="module-card"
                  data-testid={`org-card-${org.orgId}`}
                >
                  <div className="module-card-top">
                    <span className="badge">{ROLE_LABELS[org.role] ?? org.role}</span>
                    <span className="status-pill status-pill--ok">{org.plan}</span>
                  </div>
                  <h3 className="feature-card-title">{org.name}</h3>
                  <p className="status-timestamp">
                    {org.slug} · {org.memberCount} {org.memberCount === 1 ? 'member' : 'members'}
                  </p>
                  <div className="hero-actions">
                    <button
                      type="button"
                      className="cta-button cta-button--primary"
                      data-testid={`open-org-members-${org.orgId}`}
                      onClick={() => onOpenOrgMembers(org.orgId)}
                    >
                      Members &amp; Roles
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
