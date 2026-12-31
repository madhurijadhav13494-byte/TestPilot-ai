import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  listRegressionSelections,
  runRegressionSelection,
  type RegressionSelectionMode,
  type RegressionSelectionResponse,
} from './regressionApi';

export interface RegressionPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function tierPill(tier: string): string {
  if (tier === 'critical') return 'status-pill status-pill--error';
  if (tier === 'high') return 'status-pill status-pill--loading';
  return 'status-pill status-pill--ok';
}

export function RegressionPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: RegressionPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [mode, setMode] = useState<RegressionSelectionMode>('smart');
  const [baseRef, setBaseRef] = useState('main');
  const [headRef, setHeadRef] = useState('develop');
  const [changedFilesText, setChangedFilesText] = useState('');
  const [selections, setSelections] = useState<RegressionSelectionResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
        setLoading(false);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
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
      setRepositories([]);
      setSelections([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadOrgs(controller.signal);
    return () => controller.abort();
  }, [currentUser, sessionLoading, loadOrgs]);

  useEffect(() => {
    if (!currentUser || !selectedOrgId) return;
    const controller = new AbortController();
    setLoading(true);
    void listRepositories(selectedOrgId, controller.signal)
      .then((repos) => {
        setRepositories(repos);
        setSelectedRepoId((prev) =>
          prev && repos.some((r) => r.id === prev) ? prev : (repos[0]?.id ?? ''),
        );
        if (repos.length === 0) {
          setSelections([]);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load repositories.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [currentUser, selectedOrgId]);

  useEffect(() => {
    if (!currentUser || !selectedRepoId) return;
    const controller = new AbortController();
    setLoading(true);
    void listRegressionSelections(selectedRepoId, controller.signal)
      .then((items) => setSelections(items))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load regression selections.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const executeSelection = async (overrideMode?: RegressionSelectionMode) => {
    if (!selectedRepoId) {
      setError('Select a repository to run regression selection.');
      return;
    }
    const activeMode = overrideMode ?? mode;
    if (overrideMode) setMode(overrideMode);
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const changedFiles = changedFilesText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const created = await runRegressionSelection(selectedRepoId, {
        mode: activeMode,
        ...(baseRef.trim() ? { baseRef: baseRef.trim() } : {}),
        ...(headRef.trim() ? { headRef: headRef.trim() } : {}),
        ...(changedFiles.length > 0 ? { changedFiles } : {}),
      });
      setSelections((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setNotice(
        `Selected ${created.summary.selectedTestsCount} of ${created.summary.fullSuiteCount} test(s) in ${created.mode} mode.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run regression selection.');
    } finally {
      setRunning(false);
    }
  };

  const latest = selections[0] ?? null;

  return (
    <section
      className="module-page"
      data-testid="module-page-regression"
      aria-labelledby="module-heading-regression"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module G</span>
          {latest && (
            <span className="status-pill status-pill--ok" data-testid="regression-mode-badge">
              {latest.mode} mode
            </span>
          )}
        </div>
        <h2 id="module-heading-regression" className="module-page-title">
          Smart Regression
        </h2>
        <p className="module-page-description">
          Compare commits against the base branch, map changed files and functions to tests via the
          knowledge graph, review selection rationale, or override with the full suite.
        </p>
      </div>

      {!currentUser ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to select regression tests</h3>
          <p className="feature-card-body">
            Regression selections use your organization&apos;s repository commits and knowledge
            graph.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="regression-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button type="button" className="cta-button" onClick={onNavigateRegister}>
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
            <div className="auth-alert auth-alert--success" role="status" data-testid="regression-notice">
              <span>{notice}</span>
            </div>
          )}
          {error && (
            <div className="auth-alert auth-alert--error" role="alert" data-testid="regression-error">
              <span>{error}</span>
            </div>
          )}

          <article className="status-card" data-testid="regression-controls-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Configure regression selection</h3>
              <div className="hero-badge-row" data-testid="regression-mode-toggle">
                <label className="module-planned-item">
                  <input
                    type="radio"
                    name="regression-mode"
                    value="smart"
                    checked={mode === 'smart'}
                    data-testid="regression-mode-smart"
                    onChange={() => setMode('smart')}
                  />{' '}
                  Smart Selection
                </label>
                <label className="module-planned-item">
                  <input
                    type="radio"
                    name="regression-mode"
                    value="full"
                    checked={mode === 'full'}
                    data-testid="regression-mode-full"
                    onChange={() => setMode('full')}
                  />{' '}
                  Full Suite
                </label>
              </div>
            </div>
            <div className="invite-form-grid">
              <select
                className="auth-input role-select"
                aria-label="Select organization"
                value={selectedOrgId}
                data-testid="regression-org-select"
                onChange={(event) => setSelectedOrgId(event.target.value)}
              >
                {organizations.map((org) => (
                  <option key={org.orgId} value={org.orgId}>
                    {org.name} ({org.role})
                  </option>
                ))}
              </select>
              <select
                className="auth-input role-select"
                aria-label="Select repository"
                value={selectedRepoId}
                data-testid="regression-repo-select"
                onChange={(event) => setSelectedRepoId(event.target.value)}
              >
                {repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.fullName}
                  </option>
                ))}
              </select>
              <input
                className="auth-input"
                type="text"
                aria-label="Base branch or commit"
                placeholder="Base ref (e.g. main)"
                value={baseRef}
                data-testid="regression-base-ref-input"
                onChange={(event) => setBaseRef(event.target.value)}
              />
              <input
                className="auth-input"
                type="text"
                aria-label="Head branch or commit"
                placeholder="Head ref (e.g. develop)"
                value={headRef}
                data-testid="regression-head-ref-input"
                onChange={(event) => setHeadRef(event.target.value)}
              />
              <button
                type="button"
                className="cta-button cta-button--primary"
                disabled={running || !selectedRepoId}
                data-testid="run-regression-selection-button"
                onClick={() => void executeSelection()}
              >
                {running ? 'Selecting...' : 'Run Regression Selection'}
              </button>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <label className="feature-card-body" htmlFor="regression-changed-files-input">
                Optional changed file paths override (one per line)
              </label>
              <textarea
                id="regression-changed-files-input"
                className="auth-input"
                rows={2}
                placeholder="e.g. src/auth/token.ts"
                value={changedFilesText}
                data-testid="regression-changed-files-input"
                onChange={(event) => setChangedFilesText(event.target.value)}
                style={{ width: '100%', marginTop: '0.35rem', resize: 'vertical' }}
              />
            </div>
          </article>

          {loading ? (
            <div className="module-empty-state" data-testid="regression-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                Loading regression selections...
              </div>
            </div>
          ) : !latest ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No regression selections yet</h3>
              <p className="feature-card-body">
                Run smart selection to map changed files and functions to impacted tests, or choose
                the full-suite option for complete coverage.
              </p>
            </div>
          ) : (
            <article className="status-card" data-testid="regression-results-card">
              <div className="status-card-header">
                <div>
                  <h3 className="feature-card-title">
                    Selected tests ({latest.summary.selectedTestsCount} /{' '}
                    {latest.summary.fullSuiteCount})
                  </h3>
                  <p className="feature-card-body" data-testid="regression-rationale">
                    <strong>Rationale:</strong> {latest.rationale}
                  </p>
                </div>
                {latest.mode === 'smart' && (
                  <button
                    type="button"
                    className="refresh-button"
                    disabled={running}
                    data-testid="regression-full-suite-button"
                    onClick={() => void executeSelection('full')}
                  >
                    Run Full Suite Instead
                  </button>
                )}
              </div>

              <div className="hero-badge-row" style={{ marginBottom: '0.75rem' }}>
                <span className="badge">
                  Changed files: {latest.summary.changedFilesCount}
                </span>
                <span className="badge">
                  Changed functions: {latest.summary.changedFunctionsCount}
                </span>
                <span className="badge">
                  Impacted files: {latest.summary.impactedFilesCount}
                </span>
                <span className="badge" data-testid="regression-savings-badge">
                  Savings: {latest.summary.estimatedSavingsPercent}%
                </span>
              </div>

              {latest.changedFunctions.length > 0 && (
                <div style={{ marginBottom: '0.75rem' }} data-testid="regression-changed-functions">
                  <p className="feature-card-body">
                    <strong>Changed symbols:</strong>{' '}
                    {latest.changedFunctions.map((fn) => `${fn.name} (${fn.filePath})`).join(', ')}
                  </p>
                </div>
              )}

              <ul className="org-list" data-testid="regression-selected-tests-list">
                {latest.selectedTests.map((tc) => (
                  <li key={tc.id} className="org-list-row" data-testid={`regression-test-${tc.id}`}>
                    <div style={{ width: '100%' }}>
                      <div className="hero-badge-row">
                        <span className={tierPill(tc.tier)}>{tc.tier}</span>
                        <span className="badge">score: {tc.priorityScore}</span>
                        <span className="badge">{tc.category}</span>
                        <strong>{tc.name}</strong>
                      </div>
                      <p className="feature-card-body">
                        Target: <code>{tc.target}</code>
                        {tc.depth !== null ? ` · Graph depth: ${tc.depth}` : ''}
                      </p>
                      <p className="feature-card-body">
                        <strong>Why selected:</strong> {tc.selectionReason}
                      </p>
                      {tc.dependencyPath.length > 0 && (
                        <p className="feature-card-body">
                          Path: <code>{tc.dependencyPath.join(' -> ')}</code>
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          )}
        </>
      )}
    </section>
  );
}
