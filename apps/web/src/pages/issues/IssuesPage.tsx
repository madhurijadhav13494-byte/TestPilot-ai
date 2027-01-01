import { useCallback, useEffect, useState } from 'react';
import {
  FindingConfidenceBadge,
  FindingKindBadge,
  findingItemClassName,
  findingKindLabel,
} from '../../components';
import type { AuthUser } from '../auth';
import { listExecutions, type TestExecutionResponse } from '../executions/executionsApi';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  getIssue,
  ISSUE_KIND_OPTIONS,
  ISSUE_SEVERITY_OPTIONS,
  ISSUE_STATUS_OPTIONS,
  listIssues,
  runFailureAnalysis,
  updateIssueStatus,
  type IssueKind,
  type IssueReport,
  type IssueSeverity,
  type IssueStatus,
} from './issuesApi';

export interface IssuesPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function severityPillClass(severity: IssueSeverity): string {
  if (severity === 'critical' || severity === 'high') {
    return 'status-pill status-pill--error';
  }
  if (severity === 'medium') {
    return 'status-pill status-pill--loading';
  }
  return 'status-pill status-pill--ok';
}

function formatLocation(issue: IssueReport): string {
  if (!issue.filePath) return 'N/A';
  if (issue.lineStart && issue.lineEnd && issue.lineEnd !== issue.lineStart) {
    return `${issue.filePath}:${issue.lineStart}-${issue.lineEnd}`;
  }
  if (issue.lineStart) {
    return `${issue.filePath}:${issue.lineStart}`;
  }
  return issue.filePath;
}

export function IssuesPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: IssuesPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [executions, setExecutions] = useState<TestExecutionResponse[]>([]);
  const [selectedExecutionId, setSelectedExecutionId] = useState('');

  const [severityFilter, setSeverityFilter] = useState<IssueSeverity | ''>('');
  const [kindFilter, setKindFilter] = useState<IssueKind | ''>('');
  const [fileFilter, setFileFilter] = useState('');

  const [issues, setIssues] = useState<IssueReport[]>([]);
  const [selectedIssue, setSelectedIssue] = useState<IssueReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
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
      setIssues([]);
      setSelectedIssue(null);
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
    void listRepositories(selectedOrgId, controller.signal)
      .then((repos) => {
        setRepositories(repos);
        setSelectedRepoId((prev) =>
          prev && repos.some((r) => r.id === prev) ? prev : (repos[0]?.id ?? ''),
        );
        if (repos.length === 0) {
          setExecutions([]);
          setSelectedExecutionId('');
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load repositories.');
      });
    return () => controller.abort();
  }, [currentUser, selectedOrgId]);

  useEffect(() => {
    if (!currentUser || !selectedRepoId) {
      setExecutions([]);
      setSelectedExecutionId('');
      return;
    }
    const controller = new AbortController();
    void listExecutions(selectedRepoId, controller.signal)
      .then((items) => {
        setExecutions(items);
        setSelectedExecutionId((prev) =>
          prev && items.some((e) => e.executionId === prev) ? prev : (items[0]?.executionId ?? ''),
        );
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load executions.');
      });
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const fetchIssues = useCallback(
    async (signal?: AbortSignal) => {
      if (!currentUser) return;
      setLoading(true);
      setError(null);
      try {
        const res = await listIssues(
          {
            severity: severityFilter,
            kind: kindFilter,
            file: fileFilter,
            repositoryId: selectedRepoId || undefined,
          },
          signal,
        );
        setIssues(res.issues);
        setSelectedIssue((prev) => {
          if (res.issues.length === 0) return null;
          if (prev && res.issues.some((i) => i.id === prev.id)) {
            return res.issues.find((i) => i.id === prev.id) ?? res.issues[0];
          }
          return res.issues[0];
        });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load issues.');
      } finally {
        setLoading(false);
      }
    },
    [currentUser, severityFilter, kindFilter, fileFilter, selectedRepoId],
  );

  useEffect(() => {
    if (!currentUser) return;
    const controller = new AbortController();
    void fetchIssues(controller.signal);
    return () => controller.abort();
  }, [currentUser, fetchIssues]);

  const handleSelectIssue = async (issue: IssueReport) => {
    setSelectedIssue(issue);
    try {
      const detailed = await getIssue(issue.id);
      setSelectedIssue(detailed);
    } catch {
      // Keep list record visible if detail fetch fails transiently
    }
  };

  const handleRunAnalysis = async () => {
    if (!selectedExecutionId) {
      setError('Select a test execution before running failure analysis.');
      return;
    }
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const result = await runFailureAnalysis(selectedExecutionId, { replaceExisting: true });
      setNotice(
        `Failure analysis completed: ${result.summary.total} issue(s) (${result.summary.confirmedFailures} confirmed, ${result.summary.aiPotentialIssues} AI potential).`,
      );
      await fetchIssues();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failure analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStatusChange = async (nextStatus: IssueStatus) => {
    if (!selectedIssue) return;
    setUpdatingStatus(true);
    setError(null);
    try {
      const updated = await updateIssueStatus(selectedIssue.id, nextStatus);
      setSelectedIssue(updated);
      setIssues((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(`Issue status updated to ${nextStatus}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update issue status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-bug-detection">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module F</span>
            <span className="status-pill status-pill--loading">Authentication Required</span>
          </div>
          <h2 className="module-page-title">Bug Detection</h2>
          <p className="module-page-description">
            Detect static issues, runtime failures, and dependency vulnerabilities with
            confirmed-failure vs AI-potential classification.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to inspect issues</h3>
          <p className="feature-card-body">
            Sign in to run failure analysis on executions and review issue reports.
          </p>
          <div className="org-action-row">
            <button
              type="button"
              className="auth-submit-button"
              data-testid="issues-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button type="button" className="refresh-button" onClick={onNavigateRegister}>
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
      </section>
    );
  }

  return (
    <section
      className="module-page"
      data-testid="module-page-bug-detection"
      aria-labelledby="issues-page-heading"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module F</span>
          <span className="status-pill status-pill--ok">Failure Analysis Active</span>
        </div>
        <h2 id="issues-page-heading" className="module-page-title">
          Bug Detection
        </h2>
        <p className="module-page-description">
          Inspect confirmed failures and AI-detected potential issues with severity, kind, and file
          filters, reproduction steps, evidence, and remediation guidance.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="issues-notice">
          <span>{notice}</span>
          <button
            type="button"
            className="auth-inline-toggle"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="issues-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="panel-card" data-testid="issues-controls-card">
        <div className="panel-card-header">
          <h3 className="feature-card-title">Analyze Execution & Filter Issues</h3>
          <button
            type="button"
            className="auth-submit-button"
            data-testid="run-failure-analysis-button"
            onClick={() => void handleRunAnalysis()}
            disabled={analyzing || !selectedExecutionId}
          >
            {analyzing ? 'Analyzing...' : 'Run Failure Analysis'}
          </button>
        </div>

        <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
          <label className="auth-label">
            Organization
            <select
              className="auth-input"
              data-testid="issues-org-select"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
            >
              {organizations.map((org) => (
                <option key={org.orgId} value={org.orgId}>
                  {org.name}
                </option>
              ))}
            </select>
          </label>

          <label className="auth-label">
            Repository
            <select
              className="auth-input"
              data-testid="issues-repo-select"
              value={selectedRepoId}
              onChange={(e) => setSelectedRepoId(e.target.value)}
            >
              <option value="">All repositories</option>
              {repositories.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.fullName}
                </option>
              ))}
            </select>
          </label>

          <label className="auth-label">
            Execution
            <select
              className="auth-input"
              data-testid="issues-execution-select"
              value={selectedExecutionId}
              onChange={(e) => setSelectedExecutionId(e.target.value)}
            >
              {executions.length === 0 ? (
                <option value="">No executions yet</option>
              ) : (
                executions.map((exec) => (
                  <option key={exec.executionId} value={exec.executionId}>
                    {exec.framework} ({exec.status}) — {exec.executionId.slice(0, 8)}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="auth-label">
            Severity
            <select
              className="auth-input"
              data-testid="issues-severity-filter"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as IssueSeverity | '')}
            >
              <option value="">All severities</option>
              {ISSUE_SEVERITY_OPTIONS.map((sev) => (
                <option key={sev} value={sev}>
                  {sev}
                </option>
              ))}
            </select>
          </label>

          <label className="auth-label">
            Kind
            <select
              className="auth-input"
              data-testid="issues-kind-filter"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as IssueKind | '')}
            >
              <option value="">All kinds</option>
              {ISSUE_KIND_OPTIONS.map((kind) => (
                <option key={kind} value={kind}>
                  {findingKindLabel(kind)}
                </option>
              ))}
            </select>
          </label>

          <label className="auth-label">
            File filter
            <input
              type="text"
              className="auth-input"
              data-testid="issues-file-filter"
              placeholder="e.g. auth.service.ts"
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
            />
          </label>
        </div>
      </div>

      {loading ? (
        <div className="module-empty-state" data-testid="issues-loading">
          <p className="feature-card-body">Loading detected issues...</p>
        </div>
      ) : issues.length === 0 ? (
        <div className="module-empty-state" data-testid="issues-empty-state">
          <h3 className="feature-card-title">No issues detected yet</h3>
          <p className="feature-card-body">
            Run failure analysis on a test execution or adjust your severity, kind, or file filters.
          </p>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(280px, 1fr) minmax(320px, 1.4fr)',
            gap: '1rem',
            alignItems: 'start',
          }}
        >
          <div className="panel-card" data-testid="issues-list">
            <h3 className="feature-card-title">Detected Issues ({issues.length})</h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0 0', display: 'grid', gap: '0.6rem' }}>
              {issues.map((issue) => {
                const isSelected = selectedIssue?.id === issue.id;
                return (
                  <li key={issue.id}>
                    <button
                      type="button"
                      className={findingItemClassName(issue.kind)}
                      data-testid={`issue-item-${issue.id}`}
                      data-finding-kind={issue.kind}
                      data-confidence={issue.confidence}
                      onClick={() => void handleSelectIssue(issue)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        cursor: 'pointer',
                        outline: isSelected ? '2px solid var(--accent-primary)' : undefined,
                        outlineOffset: isSelected ? '1px' : undefined,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          gap: 'var(--space-1-5)',
                          flexWrap: 'wrap',
                          marginBottom: 'var(--space-1-5)',
                        }}
                      >
                        <FindingKindBadge kind={issue.kind} testId={`issue-item-kind-${issue.id}`} />
                        <span className={severityPillClass(issue.severity)}>{issue.severity}</span>
                        <FindingConfidenceBadge
                          confidence={issue.confidence}
                          prefix=""
                          testId={`issue-item-confidence-${issue.id}`}
                        />
                      </div>
                      <div style={{ fontWeight: 'var(--font-weight-semibold)' }}>{issue.title}</div>
                      <div
                        className="feature-card-body"
                        style={{
                          marginTop: 'var(--space-1)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: 'var(--font-size-sm-tight)',
                        }}
                      >
                        {formatLocation(issue)}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {selectedIssue && (
            <div
              className={findingItemClassName(selectedIssue.kind, 'panel-card')}
              data-testid="issue-detail-panel"
              data-finding-kind={selectedIssue.kind}
            >
              <div className="panel-card-header">
                <div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.4rem' }}>
                    <FindingKindBadge kind={selectedIssue.kind} testId="issue-detail-kind" />
                    <span className={severityPillClass(selectedIssue.severity)} data-testid="issue-detail-severity">
                      {selectedIssue.severity}
                    </span>
                    <span className="badge">{selectedIssue.source}</span>
                    <FindingConfidenceBadge
                      confidence={selectedIssue.confidence}
                      testId="issue-detail-confidence"
                    />
                  </div>
                  <h3 className="feature-card-title" data-testid="issue-detail-title">
                    {selectedIssue.title}
                  </h3>
                </div>

                <label className="auth-label" style={{ minWidth: '140px' }}>
                  Status
                  <select
                    className="auth-input"
                    data-testid="issue-status-select"
                    value={selectedIssue.status}
                    disabled={updatingStatus}
                    onChange={(e) => void handleStatusChange(e.target.value as IssueStatus)}
                  >
                    {ISSUE_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'grid', gap: '0.85rem', marginTop: '0.75rem' }}>
                <div>
                  <strong>Location</strong>
                  <p className="feature-card-body" data-testid="issue-detail-location" style={{ fontFamily: 'var(--font-mono)' }}>
                    {formatLocation(selectedIssue)}
                  </p>
                </div>

                <div>
                  <strong>Description</strong>
                  <p className="feature-card-body" data-testid="issue-detail-description">
                    {selectedIssue.description}
                  </p>
                </div>

                <div>
                  <strong>Classification Rationale</strong>
                  <p className="feature-card-body" data-testid="issue-detail-rationale">
                    {selectedIssue.classificationRationale}
                  </p>
                </div>

                <div>
                  <strong>Reproduction</strong>
                  <p className="feature-card-body" data-testid="issue-detail-reproduction">
                    {selectedIssue.reproduction}
                  </p>
                </div>

                <div>
                  <strong>Evidence</strong>
                  {selectedIssue.evidence.length === 0 ? (
                    <p className="feature-card-body">No attached evidence.</p>
                  ) : (
                    <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.25rem' }} data-testid="issue-detail-evidence">
                      {selectedIssue.evidence.map((ev, idx) => (
                        <li key={`${ev.type}-${idx}`} style={{ marginBottom: '0.4rem' }}>
                          <div>
                            <span className="badge" style={{ marginRight: '0.35rem' }}>
                              {ev.type}
                            </span>
                            {ev.summary}
                          </div>
                          {ev.detail && (
                            <pre
                              style={{
                                fontSize: 'var(--font-size-xs)',
                                overflowX: 'auto',
                                marginTop: 'var(--space-1)',
                                padding: 'var(--space-2)',
                                background: 'var(--bg-tertiary)',
                                borderRadius: 'var(--radius-inner)',
                              }}
                            >
                              {ev.detail}
                            </pre>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <strong>Remediation</strong>
                  <p className="feature-card-body" data-testid="issue-detail-remediation">
                    {selectedIssue.remediation}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
