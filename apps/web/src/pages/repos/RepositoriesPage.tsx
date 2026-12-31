import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import {
  connectRepository,
  disconnectRepository,
  getGithubInstallFlow,
  getGithubPermissions,
  listRepositories,
  registerInstallation,
  syncRepository,
  updateRepository,
  type GithubInstallFlowResponse,
  type GithubPermissionsManifest,
  type RepositorySummary,
  type RepositorySyncStatus,
} from './reposApi';

export interface RepositoriesPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
  onNavigateOrganizations: () => void;
  onOpenRepoEvents: (repositoryId: string) => void;
  onOpenAnalysis?: () => void;
  onOpenGeneration?: () => void;
}

function parseBranchList(raw: string, fallback: string): string[] {
  const parts = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (parts.length === 0) {
    return [fallback];
  }
  return Array.from(new Set(parts));
}

function syncPillClass(status: RepositorySyncStatus): string {
  if (status === 'synced') return 'status-pill status-pill--ok';
  if (status === 'error') return 'status-pill status-pill--error';
  if (status === 'syncing' || status === 'pending') return 'status-pill status-pill--loading';
  return 'status-pill';
}

export function RepositoriesPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
  onNavigateOrganizations,
  onOpenRepoEvents,
  onOpenAnalysis,
  onOpenGeneration,
}: RepositoriesPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [installFlow, setInstallFlow] = useState<GithubInstallFlowResponse | null>(null);
  const [permissions, setPermissions] = useState<GithubPermissionsManifest | null>(null);
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [branchDrafts, setBranchDrafts] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [ghInstallId, setGhInstallId] = useState('');
  const [ghAccountLogin, setGhAccountLogin] = useState('');
  const [isRegisteringInstall, setIsRegisteringInstall] = useState(false);

  const [repoFullName, setRepoFullName] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [selectedBranchesInput, setSelectedBranchesInput] = useState('main');
  const [isConnectingRepo, setIsConnectingRepo] = useState(false);

  const [busyRepoId, setBusyRepoId] = useState<string | null>(null);

  const loadOrgWorkspace = useCallback(async (orgId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [flow, repos, perms] = await Promise.all([
        getGithubInstallFlow(orgId, signal),
        listRepositories(orgId, signal),
        getGithubPermissions(signal).catch(() => null),
      ]);
      setInstallFlow(flow);
      setPermissions(perms);
      setRepositories(repos);
      const nextDrafts: Record<string, string> = {};
      for (const repo of repos) {
        nextDrafts[repo.id] = repo.selectedBranches.join(', ');
      }
      setBranchDrafts(nextDrafts);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load repositories.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOrgs = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const orgs = await listOrganizations(signal);
      setOrganizations(orgs);
      if (orgs.length > 0) {
        setSelectedOrgId((prev) =>
          prev && orgs.some((o) => o.orgId === prev) ? prev : orgs[0].orgId,
        );
      } else {
        setSelectedOrgId('');
        setInstallFlow(null);
        setRepositories([]);
        setLoading(false);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load organizations.');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionLoading) {
      setLoading(true);
      return;
    }
    if (!currentUser) {
      setOrganizations([]);
      setSelectedOrgId('');
      setInstallFlow(null);
      setRepositories([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    void loadOrgs(controller.signal);
    return () => {
      controller.abort();
    };
  }, [currentUser, sessionLoading, loadOrgs]);

  useEffect(() => {
    if (!currentUser || !selectedOrgId) {
      return;
    }
    const controller = new AbortController();
    void loadOrgWorkspace(selectedOrgId, controller.signal);
    return () => {
      controller.abort();
    };
  }, [currentUser, selectedOrgId, loadOrgWorkspace]);

  const activeOrg = organizations.find((o) => o.orgId === selectedOrgId) ?? null;
  const canEdit = activeOrg?.role === 'admin' || activeOrg?.role === 'developer';

  const handleRegisterInstall = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrgId) return;
    setError(null);
    setNotice(null);

    if (!ghInstallId.trim() || !ghAccountLogin.trim()) {
      setError('Both GitHub installation ID and account login are required.');
      return;
    }

    setIsRegisteringInstall(true);
    try {
      const created = await registerInstallation(selectedOrgId, {
        githubInstallationId: ghInstallId.trim(),
        accountLogin: ghAccountLogin.trim(),
        accountType: 'Organization',
      });
      setInstallFlow((prev) =>
        prev
          ? {
              ...prev,
              installations: [
                created,
                ...prev.installations.filter((item) => item.id !== created.id),
              ],
            }
          : prev,
      );
      setGhInstallId('');
      setGhAccountLogin('');
      setNotice(`Linked GitHub installation for "${created.accountLogin}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to register GitHub installation.');
    } finally {
      setIsRegisteringInstall(false);
    }
  };

  const handleConnectRepo = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrgId) return;
    setError(null);
    setNotice(null);

    const trimmedName = repoFullName.trim();
    const trimmedDefault = defaultBranch.trim() || 'main';
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(trimmedName)) {
      setError('Enter repository name in "owner/repo" format.');
      return;
    }

    const branches = parseBranchList(selectedBranchesInput, trimmedDefault);
    setIsConnectingRepo(true);
    try {
      const connected = await connectRepository(selectedOrgId, {
        fullName: trimmedName,
        defaultBranch: trimmedDefault,
        selectedBranches: branches,
        installationId: installFlow?.installations[0]?.id,
        isPrivate: true,
      });
      setRepositories((prev) => [connected, ...prev.filter((r) => r.id !== connected.id)]);
      setBranchDrafts((prev) => ({
        ...prev,
        [connected.id]: connected.selectedBranches.join(', '),
      }));
      setRepoFullName('');
      setDefaultBranch('main');
      setSelectedBranchesInput('main');
      setNotice(`Connected repository "${connected.fullName}" (status: ${connected.syncStatus}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to connect repository.');
    } finally {
      setIsConnectingRepo(false);
    }
  };

  const handleSaveBranches = async (repo: RepositorySummary) => {
    if (!selectedOrgId) return;
    setBusyRepoId(repo.id);
    setError(null);
    setNotice(null);
    try {
      const nextBranches = parseBranchList(branchDrafts[repo.id] ?? '', repo.defaultBranch);
      const updated = await updateRepository(selectedOrgId, repo.id, {
        selectedBranches: nextBranches,
      });
      setRepositories((prev) => prev.map((item) => (item.id === repo.id ? updated : item)));
      setBranchDrafts((prev) => ({
        ...prev,
        [repo.id]: updated.selectedBranches.join(', '),
      }));
      setNotice(`Updated tracked branches for "${updated.fullName}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update branches.');
    } finally {
      setBusyRepoId(null);
    }
  };

  const handleSyncRepository = async (repo: RepositorySummary) => {
    setBusyRepoId(repo.id);
    setError(null);
    setNotice(null);
    try {
      const result = await syncRepository(repo.id, { triggerType: 'manual' });
      setRepositories((prev) =>
        prev.map((item) => (item.id === repo.id ? result.repository : item)),
      );
      setNotice(
        `Synchronized "${repo.fullName}": ${result.syncRun.branchesSynced} branch(es), ${result.commitsSynced} commit(s).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to synchronize repository.');
    } finally {
      setBusyRepoId(null);
    }
  };

  const handleDisconnect = async (repo: RepositorySummary) => {
    if (!selectedOrgId) return;
    setBusyRepoId(repo.id);
    setError(null);
    setNotice(null);
    try {
      await disconnectRepository(selectedOrgId, repo.id);
      setRepositories((prev) => prev.filter((item) => item.id !== repo.id));
      setNotice(`Disconnected repository "${repo.fullName}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to disconnect repository.');
    } finally {
      setBusyRepoId(null);
    }
  };

  return (
    <section
      className="module-page"
      data-testid="module-page-repositories"
      aria-labelledby="module-heading-repositories"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module B</span>
          {activeOrg && <span className="status-pill status-pill--ok">{activeOrg.name}</span>}
        </div>
        <h2 id="module-heading-repositories" className="module-page-title">
          Repositories
        </h2>
        <p className="module-page-description">
          Install the GitHub App, select repositories and branches for your organization, monitor
          sync status, and inspect push or pull request events.
        </p>
      </div>

      {!currentUser ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to manage repositories</h3>
          <p className="feature-card-body">
            Repository connections, branch selection, and webhook event feeds are isolated per
            organization.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="repos-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button
              type="button"
              className="cta-button"
              data-testid="repos-register-cta"
              onClick={onNavigateRegister}
            >
              Create account
            </button>
            <button
              type="button"
              className="refresh-button"
              data-testid="module-back-overview"
              onClick={onNavigateHome}
            >
              Back to overview
            </button>
          </div>
        </div>
      ) : (
        <>
          {notice && (
            <div className="auth-alert auth-alert--success" role="status" data-testid="repos-notice">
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
            <div className="auth-alert auth-alert--error" role="alert" data-testid="repos-error">
              <span>{error}</span>
              <button
                type="button"
                className="auth-inline-toggle"
                onClick={() =>
                  selectedOrgId ? void loadOrgWorkspace(selectedOrgId) : void loadOrgs()
                }
              >
                Retry
              </button>
            </div>
          )}

          {organizations.length > 0 && (
            <article className="status-card" data-testid="repos-org-picker-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">Active organization</h3>
                <button
                  type="button"
                  className="refresh-button"
                  data-testid="module-back-overview"
                  onClick={onNavigateHome}
                >
                  Back to overview
                </button>
              </div>
              <select
                className="auth-input role-select"
                aria-label="Select organization"
                value={selectedOrgId}
                data-testid="repos-org-select"
                onChange={(event) => setSelectedOrgId(event.target.value)}
              >
                {organizations.map((org) => (
                  <option key={org.orgId} value={org.orgId}>
                    {org.name} ({org.role})
                  </option>
                ))}
              </select>
            </article>
          )}

          {loading ? (
            <div className="module-empty-state" data-testid="repos-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                <span className="auth-spinner" aria-hidden="true" />
                Loading repositories and GitHub installation status...
              </div>
            </div>
          ) : organizations.length === 0 ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No organization selected</h3>
              <p className="feature-card-body">
                Create or join an organization first before installing the GitHub App and connecting
                repositories.
              </p>
              <div className="hero-actions">
                <button
                  type="button"
                  className="cta-button cta-button--primary"
                  data-testid="repos-create-org-cta"
                  onClick={onNavigateOrganizations}
                >
                  Go to Organizations
                </button>
                <button
                  type="button"
                  className="refresh-button"
                  data-testid="module-back-overview"
                  onClick={onNavigateHome}
                >
                  Back to overview
                </button>
              </div>
            </div>
          ) : (
            <>
              <article className="status-card" data-testid="github-install-card">
                <div className="status-card-header">
                  <h3 className="feature-card-title">GitHub App Installation</h3>
                  <span
                    className={
                      installFlow?.configured
                        ? 'status-pill status-pill--ok'
                        : 'status-pill status-pill--loading'
                    }
                    data-testid="github-install-mode"
                  >
                    {installFlow?.configured ? installFlow.mode : 'manual setup'}
                  </span>
                </div>
                <p className="feature-card-body">
                  {installFlow?.message ?? 'Install the GitHub App to synchronize repositories.'}
                </p>

                {permissions && Array.isArray(permissions.repositoryPermissions) && (
                  <div className="hero-badge-row" data-testid="github-min-permissions">
                    <span className="badge">Least privilege</span>
                    {permissions.repositoryPermissions.map((perm) => (
                      <span key={perm.name} className="module-planned-item">
                        {perm.name}: {perm.level}
                      </span>
                    ))}
                  </div>
                )}

                {installFlow?.installUrl && (
                  <div className="hero-actions">
                    <a
                      href={installFlow.installUrl}
                      className="cta-button cta-button--primary"
                      target="_blank"
                      rel="noreferrer"
                      data-testid="github-install-button"
                    >
                      Install GitHub App
                    </a>
                  </div>
                )}

                {installFlow && installFlow.installations.length > 0 && (
                  <ul className="org-list" data-testid="installations-list">
                    {installFlow.installations.map((inst) => (
                      <li
                        key={inst.id}
                        className="org-list-row"
                        data-testid={`installation-row-${inst.id}`}
                      >
                        <div>
                          <strong>{inst.accountLogin}</strong>
                          <p className="feature-card-body">
                            Installation ID: {inst.githubInstallationId} · {inst.accountType}
                          </p>
                        </div>
                        <span
                          className={
                            inst.status === 'active'
                              ? 'status-pill status-pill--ok'
                              : 'status-pill status-pill--loading'
                          }
                        >
                          {inst.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {canEdit && (
                  <form
                    className="invite-form-grid"
                    data-testid="register-installation-form"
                    onSubmit={(event) => void handleRegisterInstall(event)}
                  >
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="Installation ID (e.g. 987654)"
                      aria-label="GitHub installation ID"
                      value={ghInstallId}
                      disabled={isRegisteringInstall}
                      data-testid="install-id-input"
                      onChange={(event) => setGhInstallId(event.target.value)}
                    />
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="Account login (e.g. acme-org)"
                      aria-label="GitHub account login"
                      value={ghAccountLogin}
                      disabled={isRegisteringInstall}
                      data-testid="install-login-input"
                      onChange={(event) => setGhAccountLogin(event.target.value)}
                    />
                    <button
                      type="submit"
                      className="refresh-button"
                      disabled={isRegisteringInstall}
                      data-testid="register-install-submit"
                    >
                      {isRegisteringInstall ? 'Linking...' : 'Link Installation'}
                    </button>
                  </form>
                )}
              </article>

              {canEdit && (
                <article className="status-card" data-testid="connect-repo-card">
                  <div className="status-card-header">
                    <h3 className="feature-card-title">Connect repository &amp; branches</h3>
                    <span className="badge">Admin / Developer</span>
                  </div>
                  <form
                    className="invite-form-grid"
                    onSubmit={(event) => void handleConnectRepo(event)}
                    noValidate
                  >
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="owner/repository"
                      aria-label="Repository full name"
                      value={repoFullName}
                      disabled={isConnectingRepo}
                      data-testid="repo-full-name-input"
                      onChange={(event) => setRepoFullName(event.target.value)}
                    />
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="Default branch (main)"
                      aria-label="Default branch"
                      value={defaultBranch}
                      disabled={isConnectingRepo}
                      data-testid="repo-default-branch-input"
                      onChange={(event) => setDefaultBranch(event.target.value)}
                    />
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="Branches (e.g. main, develop)"
                      aria-label="Selected branches"
                      value={selectedBranchesInput}
                      disabled={isConnectingRepo}
                      data-testid="repo-branches-input"
                      onChange={(event) => setSelectedBranchesInput(event.target.value)}
                    />
                    <button
                      type="submit"
                      className="cta-button cta-button--primary"
                      disabled={isConnectingRepo}
                      data-testid="connect-repo-submit"
                    >
                      {isConnectingRepo ? 'Connecting...' : 'Connect Repository'}
                    </button>
                  </form>
                </article>
              )}

              {repositories.length === 0 ? (
                <div className="module-empty-state" data-testid="module-empty-state">
                  <h3 className="feature-card-title">No repositories connected yet</h3>
                  <p className="feature-card-body">
                    Connect a repository above to track branches, receive signature-verified GitHub
                    webhooks, and view incoming push or PR events.
                  </p>
                </div>
              ) : (
                <article className="status-card" data-testid="repositories-list-card">
                  <div className="status-card-header">
                    <h3 className="feature-card-title">Connected repositories</h3>
                    <span className="badge">{repositories.length}</span>
                  </div>
                  <ul className="org-list" data-testid="repositories-list">
                    {repositories.map((repo) => (
                      <li
                        key={repo.id}
                        className="org-list-row"
                        data-testid={`repo-row-${repo.id}`}
                      >
                        <div>
                          <div className="hero-badge-row">
                            <strong>{repo.fullName}</strong>
                            <span
                              className={syncPillClass(repo.syncStatus)}
                              data-testid={`repo-sync-status-${repo.id}`}
                            >
                              {repo.syncStatus}
                            </span>
                            <span className="badge">{repo.isPrivate ? 'Private' : 'Public'}</span>
                          </div>
                          <p className="feature-card-body">
                            Default: <code>{repo.defaultBranch}</code> · Tracked:{' '}
                            {repo.selectedBranches.join(', ')}
                            {repo.lastSyncedAt
                              ? ` · Last sync ${new Date(repo.lastSyncedAt).toLocaleString()}`
                              : ''}
                          </p>
                          {canEdit && (
                            <div className="inline-token-form">
                              <input
                                type="text"
                                className="auth-input"
                                aria-label={`Branches for ${repo.fullName}`}
                                value={branchDrafts[repo.id] ?? repo.selectedBranches.join(', ')}
                                disabled={busyRepoId === repo.id}
                                data-testid={`repo-branches-edit-${repo.id}`}
                                onChange={(event) =>
                                  setBranchDrafts((prev) => ({
                                    ...prev,
                                    [repo.id]: event.target.value,
                                  }))
                                }
                              />
                              <button
                                type="button"
                                className="refresh-button"
                                disabled={busyRepoId === repo.id}
                                data-testid={`repo-save-branches-${repo.id}`}
                                onClick={() => void handleSaveBranches(repo)}
                              >
                                Save branches
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="hero-actions">
                          {activeOrg?.role !== 'viewer' && (
                            <button
                              type="button"
                              className="refresh-button"
                              disabled={busyRepoId === repo.id}
                              data-testid={`repo-sync-button-${repo.id}`}
                              onClick={() => void handleSyncRepository(repo)}
                            >
                              {busyRepoId === repo.id ? 'Syncing...' : 'Sync Now'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="cta-button cta-button--primary"
                            data-testid={`repo-events-button-${repo.id}`}
                            onClick={() => onOpenRepoEvents(repo.id)}
                          >
                            View Events
                          </button>
                          {onOpenAnalysis && (
                            <button
                              type="button"
                              className="refresh-button"
                              data-testid={`repo-analysis-button-${repo.id}`}
                              onClick={onOpenAnalysis}
                            >
                              Code Analysis
                            </button>
                          )}
                          {onOpenGeneration && (
                            <button
                              type="button"
                              className="refresh-button"
                              data-testid={`repo-generation-button-${repo.id}`}
                              onClick={onOpenGeneration}
                            >
                              Generate Tests
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              className="refresh-button"
                              disabled={busyRepoId === repo.id}
                              data-testid={`repo-disconnect-${repo.id}`}
                              onClick={() => void handleDisconnect(repo)}
                            >
                              Disconnect
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </article>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
