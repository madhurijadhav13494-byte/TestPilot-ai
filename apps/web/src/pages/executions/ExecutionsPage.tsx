import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  createExecution,
  getExecutionArtifact,
  listExecutionArtifacts,
  listExecutionHistory,
  listExecutions,
  type ExecutionArtifactResponse,
  type ExecutionHistoryEntryResponse,
  type TestExecutionResponse,
} from './executionsApi';

export interface ExecutionsPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

type DetailTab = 'logs' | 'stack-traces' | 'artifacts' | 'history';

function statusPillClass(status: string): string {
  if (status === 'completed') return 'status-pill status-pill--ok';
  if (status === 'failed' || status === 'timeout' || status === 'cancelled') {
    return 'status-pill status-pill--error';
  }
  return 'status-pill status-pill--loading';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ExecutionsPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: ExecutionsPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [executions, setExecutions] = useState<TestExecutionResponse[]>([]);
  const [selectedExecutionId, setSelectedExecutionId] = useState('');
  const [artifacts, setArtifacts] = useState<ExecutionArtifactResponse[]>([]);
  const [history, setHistory] = useState<ExecutionHistoryEntryResponse[]>([]);
  const [activeTab, setActiveTab] = useState<DetailTab>('logs');
  const [selectedArtifact, setSelectedArtifact] = useState<ExecutionArtifactResponse | null>(null);
  const [branch, setBranch] = useState('main');
  const [targetsInput, setTargetsInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [starting, setStarting] = useState(false);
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
      setExecutions([]);
      setSelectedExecutionId('');
      setArtifacts([]);
      setHistory([]);
      setSelectedArtifact(null);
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
    setError(null);
    void listRepositories(selectedOrgId, controller.signal)
      .then((repos) => {
        setRepositories(repos);
        setSelectedRepoId((prev) =>
          prev && repos.some((r) => r.id === prev) ? prev : (repos[0]?.id ?? ''),
        );
        if (repos.length === 0) {
          setExecutions([]);
          setSelectedExecutionId('');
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

  const loadExecutions = useCallback(
    async (repoId: string, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const items = await listExecutions(repoId, signal);
        setExecutions(items);
        setSelectedExecutionId((prev) =>
          prev && items.some((e) => e.executionId === prev)
            ? prev
            : (items[0]?.executionId ?? ''),
        );
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load test executions.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!currentUser || !selectedRepoId) return;
    const controller = new AbortController();
    void loadExecutions(selectedRepoId, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedRepoId, loadExecutions]);

  const loadExecutionDetails = useCallback(
    async (executionId: string, signal?: AbortSignal) => {
      setDetailLoading(true);
      setSelectedArtifact(null);
      try {
        const [artList, histList] = await Promise.all([
          listExecutionArtifacts(executionId, signal).catch(() => []),
          listExecutionHistory(executionId, signal).catch(() => []),
        ]);
        setArtifacts(Array.isArray(artList) ? artList : []);
        setHistory(Array.isArray(histList) ? histList : []);
      } finally {
        setDetailLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!currentUser || !selectedExecutionId) {
      setArtifacts([]);
      setHistory([]);
      setSelectedArtifact(null);
      return;
    }
    const controller = new AbortController();
    void loadExecutionDetails(selectedExecutionId, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedExecutionId, loadExecutionDetails]);

  const handleStartExecution = async () => {
    if (!selectedRepoId) return;
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      const testTargets = targetsInput
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      const created = await createExecution(selectedRepoId, {
        branch: branch.trim() || 'main',
        testTargets,
      });
      setExecutions((prev) => [
        created,
        ...prev.filter((item) => item.executionId !== created.executionId),
      ]);
      setSelectedExecutionId(created.executionId);
      setNotice(
        `Queued execution ${created.executionId.slice(0, 8)} on ${created.branch} (${created.environment}).`,
      );
      setTargetsInput('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start test execution.');
    } finally {
      setStarting(false);
    }
  };

  const handleViewArtifact = async (artifact: ExecutionArtifactResponse) => {
    if (!selectedExecutionId) return;
    setError(null);
    try {
      const full = await getExecutionArtifact(selectedExecutionId, artifact.artifactId);
      setSelectedArtifact(full);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load artifact content.');
    }
  };

  const selectedExecution =
    executions.find((item) => item.executionId === selectedExecutionId) ?? null;

  return (
    <section
      className="module-page"
      data-testid="module-page-test-execution"
      aria-labelledby="module-heading-test-execution"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module E</span>
          {selectedExecution && (
            <span
              className={statusPillClass(selectedExecution.status)}
              data-testid="selected-execution-status"
            >
              {selectedExecution.status}
            </span>
          )}
        </div>
        <h2 id="module-heading-test-execution" className="module-page-title">
          Test Execution
        </h2>
        <p className="module-page-description">
          Run isolated worker executions and inspect detailed run results, logs, stack traces,
          stored artifacts, and execution history.
        </p>
      </div>

      {!currentUser ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to view test executions</h3>
          <p className="feature-card-body">
            Execution runs, logs, stack traces, and artifacts are isolated per organization.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="executions-signin-cta"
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
            <div
              className="auth-alert auth-alert--success"
              role="status"
              data-testid="executions-notice"
            >
              <span>{notice}</span>
              <button
                type="button"
                className="refresh-button"
                onClick={() => setNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {error && (
            <div
              className="auth-alert auth-alert--error"
              role="alert"
              data-testid="executions-error"
            >
              <span>{error}</span>
              <button
                type="button"
                className="refresh-button"
                onClick={() => {
                  setError(null);
                  if (selectedRepoId) void loadExecutions(selectedRepoId);
                }}
              >
                Retry
              </button>
            </div>
          )}

          <article className="status-card" data-testid="executions-controls-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Trigger test execution</h3>
              <button
                type="button"
                className="refresh-button"
                data-testid="executions-refresh-button"
                disabled={loading || !selectedRepoId}
                onClick={() => {
                  if (selectedRepoId) void loadExecutions(selectedRepoId);
                  if (selectedExecutionId) void loadExecutionDetails(selectedExecutionId);
                }}
              >
                Refresh
              </button>
            </div>
            <div className="invite-form-grid">
              <select
                className="auth-input role-select"
                aria-label="Select organization"
                value={selectedOrgId}
                data-testid="executions-org-select"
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
                data-testid="executions-repo-select"
                onChange={(event) => setSelectedRepoId(event.target.value)}
              >
                {repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.fullName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                className="auth-input"
                placeholder="Branch (e.g. main)"
                aria-label="Execution branch"
                value={branch}
                data-testid="executions-branch-input"
                onChange={(event) => setBranch(event.target.value)}
              />
              <input
                type="text"
                className="auth-input"
                placeholder="Test targets (comma-separated, optional)"
                aria-label="Execution test targets"
                value={targetsInput}
                data-testid="executions-targets-input"
                onChange={(event) => setTargetsInput(event.target.value)}
              />
              <button
                type="button"
                className="cta-button cta-button--primary"
                disabled={starting || !selectedRepoId}
                data-testid="start-execution-button"
                onClick={() => void handleStartExecution()}
              >
                {starting ? 'Starting...' : 'Run Tests'}
              </button>
            </div>
          </article>

          {loading ? (
            <div className="module-empty-state" data-testid="executions-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                Loading test executions...
              </div>
            </div>
          ) : executions.length === 0 ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No test executions yet</h3>
              <p className="feature-card-body">
                Select a repository and click Run Tests to queue an isolated execution and inspect
                logs, stack traces, and artifacts.
              </p>
            </div>
          ) : (
            <div className="status-grid" data-testid="executions-content-grid">
              <article className="status-card" data-testid="executions-list-card">
                <h3 className="feature-card-title">Execution runs ({executions.length})</h3>
                <ul className="org-list" data-testid="executions-list">
                  {executions.map((exec) => (
                    <li key={exec.executionId} className="org-list-row">
                      <button
                        type="button"
                        className="refresh-button"
                        data-testid={`execution-item-${exec.executionId}`}
                        aria-pressed={exec.executionId === selectedExecutionId}
                        onClick={() => setSelectedExecutionId(exec.executionId)}
                      >
                        <strong>{exec.branch}</strong> · {exec.framework} ·{' '}
                        {exec.summary.passed}/{exec.summary.total} passed
                      </button>
                      <span className={statusPillClass(exec.status)}>{exec.status}</span>
                    </li>
                  ))}
                </ul>
              </article>

              {selectedExecution && (
                <article className="status-card" data-testid="execution-detail-card">
                  <div className="status-card-header">
                    <h3 className="feature-card-title">
                      Run detail ({selectedExecution.executionId.slice(0, 8)})
                    </h3>
                    <span className={statusPillClass(selectedExecution.status)}>
                      {selectedExecution.status}
                    </span>
                  </div>

                  <dl className="status-meta" data-testid="execution-summary-meta">
                    <div className="status-meta-row">
                      <dt>Environment</dt>
                      <dd>{selectedExecution.environment}</dd>
                    </div>
                    <div className="status-meta-row">
                      <dt>Framework</dt>
                      <dd>{selectedExecution.framework}</dd>
                    </div>
                    <div className="status-meta-row">
                      <dt>Branch / Commit</dt>
                      <dd>
                        <code>{selectedExecution.branch}</code>
                        {selectedExecution.commitSha
                          ? ` (${selectedExecution.commitSha.slice(0, 7)})`
                          : ''}
                      </dd>
                    </div>
                    <div className="status-meta-row">
                      <dt>Results</dt>
                      <dd>
                        {selectedExecution.summary.passed} passed ·{' '}
                        {selectedExecution.summary.failed} failed ·{' '}
                        {selectedExecution.summary.skipped} skipped ({selectedExecution.summary.total}{' '}
                        total)
                      </dd>
                    </div>
                    <div className="status-meta-row">
                      <dt>Duration</dt>
                      <dd>{selectedExecution.summary.durationMs} ms</dd>
                    </div>
                    {selectedExecution.exitCode !== null && (
                      <div className="status-meta-row">
                        <dt>Exit code</dt>
                        <dd>{selectedExecution.exitCode}</dd>
                      </div>
                    )}
                    {selectedExecution.error && (
                      <div className="status-meta-row">
                        <dt>Error</dt>
                        <dd data-testid="execution-error-text">{selectedExecution.error}</dd>
                      </div>
                    )}
                  </dl>

                  <div className="hero-actions" role="tablist" aria-label="Execution detail views">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'logs'}
                      className={activeTab === 'logs' ? 'cta-button cta-button--primary' : 'refresh-button'}
                      data-testid="execution-tab-logs"
                      onClick={() => setActiveTab('logs')}
                    >
                      Logs ({selectedExecution.logs.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'stack-traces'}
                      className={activeTab === 'stack-traces' ? 'cta-button cta-button--primary' : 'refresh-button'}
                      data-testid="execution-tab-stack-traces"
                      onClick={() => setActiveTab('stack-traces')}
                    >
                      Stack traces ({selectedExecution.stackTraces?.length ?? 0})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'artifacts'}
                      className={activeTab === 'artifacts' ? 'cta-button cta-button--primary' : 'refresh-button'}
                      data-testid="execution-tab-artifacts"
                      onClick={() => setActiveTab('artifacts')}
                    >
                      Artifacts ({artifacts.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'history'}
                      className={activeTab === 'history' ? 'cta-button cta-button--primary' : 'refresh-button'}
                      data-testid="execution-tab-history"
                      onClick={() => setActiveTab('history')}
                    >
                      History ({history.length})
                    </button>
                  </div>

                  {detailLoading ? (
                    <div className="auth-alert auth-alert--loading" role="status" data-testid="execution-detail-loading">
                      Loading run details...
                    </div>
                  ) : activeTab === 'logs' ? (
                    <div data-testid="execution-logs-panel">
                      {selectedExecution.logs.length === 0 ? (
                        <p className="feature-card-body">No logs recorded yet.</p>
                      ) : (
                        <pre className="auth-input" data-testid="execution-logs-output">
                          {selectedExecution.logs.join('\n')}
                        </pre>
                      )}
                    </div>
                  ) : activeTab === 'stack-traces' ? (
                    <div data-testid="execution-stack-traces-panel">
                      {(selectedExecution.stackTraces?.length ?? 0) === 0 ? (
                        <p className="feature-card-body">No stack traces recorded.</p>
                      ) : (
                        <ul className="org-list" data-testid="execution-stack-traces-list">
                          {(selectedExecution.stackTraces ?? []).map((st, idx) => (
                            <li key={`${st.testName}-${idx}`} className="org-list-row">
                              <div>
                                <strong>{st.testName}</strong> — {st.message}
                                {st.file && (
                                  <div>
                                    <code>
                                      {st.file}
                                      {st.line ? `:${st.line}` : ''}
                                    </code>
                                  </div>
                                )}
                                <pre>{st.raw}</pre>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : activeTab === 'artifacts' ? (
                    <div data-testid="execution-artifacts-panel">
                      {artifacts.length === 0 ? (
                        <p className="feature-card-body">No artifacts stored for this run.</p>
                      ) : (
                        <ul className="org-list" data-testid="execution-artifacts-list">
                          {artifacts.map((art) => (
                            <li key={art.artifactId} className="org-list-row">
                              <span>
                                <code>{art.name}</code> · {art.artifactType} ·{' '}
                                {formatBytes(art.sizeBytes)}
                              </span>
                              <button
                                type="button"
                                className="refresh-button"
                                data-testid={`view-artifact-${art.artifactId}`}
                                onClick={() => void handleViewArtifact(art)}
                              >
                                View
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {selectedArtifact && (
                        <div data-testid="artifact-preview-panel">
                          <h4 className="feature-card-title">{selectedArtifact.name}</h4>
                          <pre data-testid="artifact-preview-content">
                            {selectedArtifact.contentText ?? '(empty artifact)'}
                          </pre>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div data-testid="execution-history-panel">
                      {history.length === 0 ? (
                        <p className="feature-card-body">No execution history recorded yet.</p>
                      ) : (
                        <ul className="org-list" data-testid="execution-history-list">
                          {history.map((entry) => (
                            <li key={entry.historyId} className="org-list-row">
                              <span>
                                <strong>{entry.eventType}</strong> ({entry.actorType}) —{' '}
                                {entry.message}
                              </span>
                              <span className={statusPillClass(entry.status)}>
                                {entry.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
