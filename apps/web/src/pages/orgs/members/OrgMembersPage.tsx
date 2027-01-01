import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AuthUser } from '../../auth';
import {
  createInvitation,
  getOrgGithubSettings,
  getOrganization,
  getSubscription,
  listMembers,
  listOrgInvitations,
  removeMember,
  revokeInvitation,
  ROLE_LABELS,
  updateMemberRole,
  updateOrgGithubSettings,
  updateSubscription,
  type InvitationSummary,
  type OrganizationGithubSettingsResponse,
  type OrganizationMemberSummary,
  type OrganizationRole,
  type OrganizationSummary,
  type SubscriptionPlan,
  type SubscriptionResponse,
  type SubscriptionStatus,
} from '../orgsApi';

export interface OrgMembersPageProps {
  orgId: string;
  currentUser: AuthUser | null;
  onBack: () => void;
  onNavigateLogin: () => void;
}

const ASSIGNABLE_ROLES: readonly OrganizationRole[] = [
  'admin',
  'developer',
  'qa_engineer',
  'viewer',
];

const INVITABLE_ROLES: readonly OrganizationRole[] = [
  'developer',
  'qa_engineer',
  'viewer',
  'admin',
];

export function OrgMembersPage({
  orgId,
  currentUser,
  onBack,
  onNavigateLogin,
}: OrgMembersPageProps) {
  const [org, setOrg] = useState<OrganizationSummary | null>(null);
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrganizationRole>('developer');
  const [isInviting, setIsInviting] = useState(false);
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('free');
  const [selectedSubStatus, setSelectedSubStatus] = useState<SubscriptionStatus>('active');
  const [isUpdatingPlan, setIsUpdatingPlan] = useState(false);
  const [githubSettings, setGithubSettings] = useState<OrganizationGithubSettingsResponse | null>(
    null,
  );
  const [prCommentsEnabled, setPrCommentsEnabled] = useState(false);
  const [prStatusChecksEnabled, setPrStatusChecksEnabled] = useState(true);
  const [checkName, setCheckName] = useState('TestPilot AI Tests');
  const [isSavingGithubSettings, setIsSavingGithubSettings] = useState(false);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [orgData, membersData, invitesData, subData, ghSettings] = await Promise.all([
          getOrganization(orgId, signal),
          listMembers(orgId, signal),
          listOrgInvitations(orgId, signal),
          getSubscription(orgId, signal),
          getOrgGithubSettings(orgId, signal).catch(() => null),
        ]);
        setOrg(orgData);
        setMembers(membersData);
        setInvitations(invitesData);
        setSubscription(subData);
        setSelectedPlan(subData.plan);
        setSelectedSubStatus(subData.status);
        if (ghSettings) {
          setGithubSettings(ghSettings);
          setPrCommentsEnabled(Boolean(ghSettings.prCommentsEnabled));
          setPrStatusChecksEnabled(Boolean(ghSettings.prStatusChecksEnabled));
          setCheckName(ghSettings.checkName || 'TestPilot AI Tests');
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load organization members.');
      } finally {
        setLoading(false);
      }
    },
    [orgId],
  );

  useEffect(() => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => {
      controller.abort();
    };
  }, [currentUser, loadAll]);

  const isAdmin = org?.role === 'admin';

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setCreatedToken(null);

    if (!inviteEmail.trim()) {
      setError('Invitee email is required.');
      return;
    }

    setIsInviting(true);
    try {
      const created = await createInvitation(orgId, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInvitations((prev) => [created, ...prev]);
      setCreatedToken(created.token);
      setInviteEmail('');
      setNotice(`Invitation created for ${created.email} as ${ROLE_LABELS[created.role]}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create invitation.');
    } finally {
      setIsInviting(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: OrganizationRole) => {
    setUpdatingUserId(userId);
    setError(null);
    setNotice(null);
    try {
      await updateMemberRole(orgId, userId, nextRole);
      setMembers((prev) =>
        prev.map((member) => (member.userId === userId ? { ...member, role: nextRole } : member)),
      );
      if (currentUser?.id === userId) {
        setOrg((prev) => (prev ? { ...prev, role: nextRole } : prev));
      }
      setNotice(`Updated member role to ${ROLE_LABELS[nextRole]}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update role.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRemoveMember = async (member: OrganizationMemberSummary) => {
    setUpdatingUserId(member.userId);
    setError(null);
    setNotice(null);
    try {
      await removeMember(orgId, member.userId);
      setMembers((prev) => prev.filter((item) => item.userId !== member.userId));
      setNotice(`Removed ${member.email} from the organization.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to remove member.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRevoke = async (invitationId: string) => {
    setRevokingId(invitationId);
    setError(null);
    setNotice(null);
    try {
      const updated = await revokeInvitation(orgId, invitationId);
      setInvitations((prev) =>
        prev.map((item) => (item.invitationId === invitationId ? updated : item)),
      );
      setNotice('Invitation revoked.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invitation.');
    } finally {
      setRevokingId(null);
    }
  };

  const handlePlanSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsUpdatingPlan(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSubscription(orgId, {
        plan: selectedPlan,
        status: selectedSubStatus,
      });
      setSubscription(updated);
      setSelectedSubStatus(updated.status);
      setOrg((prev) => (prev ? { ...prev, plan: updated.plan } : prev));
      setNotice(`Subscription plan updated to ${updated.plan} (${updated.status}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription plan.');
    } finally {
      setIsUpdatingPlan(false);
    }
  };

  const handleGithubSettingsSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSavingGithubSettings(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateOrgGithubSettings(orgId, {
        prStatusChecksEnabled,
        prCommentsEnabled,
        checkName: checkName.trim() || 'TestPilot AI Tests',
      });
      setGithubSettings(updated);
      setPrCommentsEnabled(updated.prCommentsEnabled);
      setPrStatusChecksEnabled(updated.prStatusChecksEnabled);
      setCheckName(updated.checkName);
      setNotice(
        `GitHub PR settings saved (PR comments ${updated.prCommentsEnabled ? 'enabled' : 'disabled'}).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save GitHub PR settings.');
    } finally {
      setIsSavingGithubSettings(false);
    }
  };

  if (!currentUser) {
    return (
      <section className="module-page" data-testid="org-members-page">
        <div className="module-empty-state">
          <h2 className="feature-card-title">Sign in required</h2>
          <p className="feature-card-body">Sign in to view organization members and roles.</p>
          <button type="button" className="cta-button cta-button--primary" onClick={onNavigateLogin}>
            Sign in
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="module-page"
      data-testid="org-members-page"
      data-state={loading ? 'loading' : error && !org ? 'error' : 'filled'}
      aria-labelledby="org-members-heading"
    >
      <div className="module-page-header">
        <div className="hero-actions">
          <button
            type="button"
            className="refresh-button"
            data-testid="back-to-orgs"
            onClick={onBack}
          >
            ← Back to Organizations
          </button>
        </div>
        <div className="hero-badge-row">
          <span className="badge">{org ? ROLE_LABELS[org.role] : 'Organization'}</span>
          {subscription && (
            <span className="status-pill status-pill--ok">Plan: {subscription.plan}</span>
          )}
        </div>
        <h2 id="org-members-heading" className="module-page-title">
          {org ? `${org.name} — Members & Invitations` : 'Members & Invitations'}
        </h2>
        <p className="module-page-description">
          Assign Admin, Developer, QA Engineer, or Viewer roles, invite teammates, revoke pending
          invitations, and manage the organization plan.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="members-notice">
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

      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="members-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => void loadAll()}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="module-empty-state" data-testid="members-loading">
          <div className="auth-alert auth-alert--loading" role="status">
            <span className="auth-spinner" aria-hidden="true" />
            Loading members and invitations...
          </div>
        </div>
      ) : (
        org && (
          <>
            <article className="status-card" data-testid="members-list-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">Team members</h3>
                <span className="badge">{members.length}</span>
              </div>
              <div className="members-table-wrap">
                <table className="members-table" data-testid="members-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Email</th>
                      <th>GitHub</th>
                      <th>Role</th>
                      {isAdmin && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.userId} data-testid={`member-row-${member.userId}`}>
                        <td>{member.name}</td>
                        <td>{member.email}</td>
                        <td>{member.githubConnected ? 'Connected' : '—'}</td>
                        <td>
                          {isAdmin ? (
                            <select
                              className="auth-input role-select"
                              aria-label={`Role for ${member.email}`}
                              value={member.role}
                              disabled={updatingUserId === member.userId}
                              data-testid={`role-select-${member.userId}`}
                              onChange={(event) =>
                                void handleRoleChange(
                                  member.userId,
                                  event.target.value as OrganizationRole,
                                )
                              }
                            >
                              {ASSIGNABLE_ROLES.map((role) => (
                                <option key={role} value={role}>
                                  {ROLE_LABELS[role]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="badge">{ROLE_LABELS[member.role]}</span>
                          )}
                        </td>
                        {isAdmin && (
                          <td>
                            <button
                              type="button"
                              className="refresh-button"
                              disabled={updatingUserId === member.userId}
                              data-testid={`remove-member-${member.userId}`}
                              onClick={() => void handleRemoveMember(member)}
                            >
                              Remove
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            {isAdmin && (
              <article className="status-card" data-testid="invite-member-card">
                <div className="status-card-header">
                  <h3 className="feature-card-title">Invite a teammate</h3>
                  <span className="badge">Admin only</span>
                </div>
                <form
                  className="invite-form-grid"
                  onSubmit={(event) => void handleInvite(event)}
                  noValidate
                >
                  <input
                    type="email"
                    className="auth-input"
                    placeholder="teammate@company.com"
                    aria-label="Teammate email"
                    value={inviteEmail}
                    disabled={isInviting}
                    data-testid="invite-email-input"
                    onChange={(event) => setInviteEmail(event.target.value)}
                  />
                  <select
                    className="auth-input role-select"
                    aria-label="Invitation role"
                    value={inviteRole}
                    disabled={isInviting}
                    data-testid="invite-role-select"
                    onChange={(event) => setInviteRole(event.target.value as OrganizationRole)}
                  >
                    {INVITABLE_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="cta-button cta-button--primary"
                    disabled={isInviting}
                    data-testid="invite-submit"
                  >
                    {isInviting ? 'Inviting...' : 'Send invite'}
                  </button>
                </form>

                {createdToken && (
                  <div
                    className="invite-token-box"
                    data-testid="created-invite-token-box"
                    role="status"
                  >
                    <span>Share this one-time invitation token with your teammate:</span>
                    <code className="invite-token-code" data-testid="created-invite-token">
                      {createdToken}
                    </code>
                  </div>
                )}
              </article>
            )}

            <article className="status-card" data-testid="org-invitations-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">Invitations</h3>
                <span className="badge">{invitations.length}</span>
              </div>
              {invitations.length === 0 ? (
                <p className="feature-card-body" data-testid="invitations-empty">
                  No invitations have been sent for this organization yet.
                </p>
              ) : (
                <ul className="org-list" data-testid="org-invitations-list">
                  {invitations.map((invite) => (
                    <li
                      key={invite.invitationId}
                      className="org-list-row"
                      data-testid={`invite-row-${invite.invitationId}`}
                    >
                      <div>
                        <strong>{invite.email}</strong>
                        <p className="feature-card-body">
                          Role: {ROLE_LABELS[invite.role]} · Expires{' '}
                          {new Date(invite.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="hero-actions">
                        <span
                          className={
                            invite.status === 'accepted'
                              ? 'status-pill status-pill--ok'
                              : invite.status === 'pending'
                                ? 'status-pill status-pill--loading'
                                : 'status-pill status-pill--error'
                          }
                          data-testid={`invite-status-${invite.invitationId}`}
                        >
                          {invite.status}
                        </span>
                        {isAdmin && invite.status === 'pending' && (
                          <button
                            type="button"
                            className="refresh-button"
                            disabled={revokingId === invite.invitationId}
                            data-testid={`revoke-invite-${invite.invitationId}`}
                            onClick={() => void handleRevoke(invite.invitationId)}
                          >
                            {revokingId === invite.invitationId ? 'Revoking...' : 'Revoke'}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            {subscription && (
              <article className="status-card" data-testid="subscription-card">
                <div className="status-card-header">
                  <h3 className="feature-card-title">Subscription &amp; Billing</h3>
                  <span className="status-pill status-pill--ok" data-testid="subscription-plan">
                    {subscription.plan} ({subscription.status})
                  </span>
                </div>
                {isAdmin ? (
                  <form
                    className="inline-token-form"
                    onSubmit={(event) => void handlePlanSave(event)}
                  >
                    <select
                      className="auth-input role-select"
                      aria-label="Subscription plan"
                      value={selectedPlan}
                      disabled={isUpdatingPlan}
                      data-testid="subscription-plan-select"
                      onChange={(event) => setSelectedPlan(event.target.value as SubscriptionPlan)}
                    >
                      {subscription.availablePlans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name}{' '}
                          {plan.monthlyPriceUsd === null
                            ? '(Custom)'
                            : `($${plan.monthlyPriceUsd}/mo)`}
                        </option>
                      ))}
                    </select>
                    <select
                      className="auth-input role-select"
                      aria-label="Subscription status"
                      value={selectedSubStatus}
                      disabled={isUpdatingPlan}
                      data-testid="subscription-status-select"
                      onChange={(event) =>
                        setSelectedSubStatus(event.target.value as SubscriptionStatus)
                      }
                    >
                      <option value="active">Active</option>
                      <option value="past_due">Past Due</option>
                      <option value="cancelled">Canceled</option>
                    </select>
                    <button
                      type="submit"
                      className="cta-button cta-button--primary"
                      disabled={isUpdatingPlan}
                      data-testid="subscription-save"
                    >
                      {isUpdatingPlan ? 'Saving...' : 'Update plan'}
                    </button>
                  </form>
                ) : (
                  <p className="feature-card-body">
                    Only organization Admins can change the subscription plan.
                  </p>
                )}
              </article>
            )}

            <article className="status-card" data-testid="org-github-settings-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">GitHub PR Checks &amp; Comments</h3>
                <span
                  className={
                    prCommentsEnabled ? 'status-pill status-pill--ok' : 'status-pill'
                  }
                  data-testid="org-pr-comments-status"
                >
                  PR comments: {prCommentsEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              {isAdmin ? (
                <form
                  className="invite-form-grid"
                  onSubmit={(event) => void handleGithubSettingsSave(event)}
                >
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="Check name"
                    aria-label="GitHub check name"
                    value={checkName}
                    disabled={isSavingGithubSettings}
                    data-testid="github-check-name-input"
                    onChange={(event) => setCheckName(event.target.value)}
                  />
                  <label className="feature-card-body">
                    <input
                      type="checkbox"
                      checked={prStatusChecksEnabled}
                      disabled={isSavingGithubSettings}
                      data-testid="github-status-checks-toggle"
                      onChange={(event) => setPrStatusChecksEnabled(event.target.checked)}
                    />{' '}
                    Update PR status &amp; GitHub Checks
                  </label>
                  <label className="feature-card-body">
                    <input
                      type="checkbox"
                      checked={prCommentsEnabled}
                      disabled={isSavingGithubSettings}
                      data-testid="github-pr-comments-toggle"
                      onChange={(event) => setPrCommentsEnabled(event.target.checked)}
                    />{' '}
                    Post PR summary comments
                  </label>
                  <button
                    type="submit"
                    className="cta-button cta-button--primary"
                    disabled={isSavingGithubSettings}
                    data-testid="github-settings-save"
                  >
                    {isSavingGithubSettings ? 'Saving...' : 'Save PR settings'}
                  </button>
                </form>
              ) : (
                <p className="feature-card-body">
                  Check name: <code>{githubSettings?.checkName ?? checkName}</code> · Only
                  organization Admins can update GitHub PR settings.
                </p>
              )}
            </article>
          </>
        )
      )}
    </section>
  );
}
