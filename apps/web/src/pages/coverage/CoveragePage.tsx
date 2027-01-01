import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listExecutions, type TestExecutionResponse } from '../executions/executionsApi';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  getRepositoryCoverage,
  submitExecutionCoverage,
  type RepositoryCoverageResponse,
} from './coverageApi';

export interface CoveragePageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

export function CoveragePage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: CoveragePageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [executions, setExecutions] = useState<TestExecutionResponse[]>([]);
  const [selectedExecutionId, setSelectedExecutionId] = useState('');
  const [format, setFormat] = useState('vitest-coverage');
  const [commitSha, setCommitSha] = useState('');
  const [payloadText, setPayloadText] = useState('');
  const [coverageData, setCoverageData] = useState<RepositoryCoverageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOrgs = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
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
      setCoverageData(null);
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
        if (repos.length === 0) setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load repositories.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [currentUser, selectedOrgId]);

  const loadCoverageAndExecutions = useCallback(async (repoId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [cov, execs] = await Promise.all([
        getRepositoryCoverage(repoId, signal),
        listExecutions(repoId, signal).catch(() => [] as TestExecutionResponse[]),
      ]);
      setCoverageData(cov);
      setExecutions(execs);
      setSelectedExecutionId((prev) =>
        prev && execs.some((e) => e.executionId === prev) ? prev : (execs[0]?.executionId ?? ''),
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to load coverage data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser || !selectedRepoId) return;
    const controller = new AbortController();
    void loadCoverageAndExecutions(selectedRepoId, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedRepoId, loadCoverageAndExecutions]);

  const handleIngestCoverage = async () => {
    if (!selectedExecutionId || !payloadText.trim()) {
      setError('Select an execution and paste a coverage report payload.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await submitExecutionCoverage(selectedExecutionId, {
        format,
        payload: payloadText.trim(),
        ...(commitSha.trim() ? { commitSha: commitSha.trim() } : {}),
      });
      setNotice('Coverage report analyzed and quality scorecard updated.');
      setPayloadText('');
      setCommitSha('');
      await loadCoverageAndExecutions(selectedRepoId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to analyze coverage payload.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-coverage">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module J</span>
            <span className="status-pill status-pill--loading">Authentication Required</span>
          </div>
          <h2 className="module-page-title">Coverage</h2>
          <p className="module-page-description">
            Track line, branch, function, and module coverage alongside execution pass rate,
            confirmed failures, and E2E reliability — coverage is never shown as the sole quality
            measure.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to view coverage</h3>
          <p className="feature-card-body">
            Sign in to inspect coverage trends, uncovered code hotspots, and multi-signal quality
            scorecards.
          </p>
          <div className="org-action-row">
            <button
              type="button"
              className="auth-submit-button"
              data-testid="coverage-signin-cta"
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

  const latest = coverageData?.latest ?? null;
  const scorecard = coverageData?.scorecard ?? null;
  const comparison = coverageData?.comparison ?? latest?.comparison ?? null;
  const trends = coverageData?.trends ?? [];
  const reports = coverageData?.reports ?? [];
  const formatDelta = (value: number) => `${value > 0 ? '+' : ''}${value}%`;
  const scorecardPillClass =
    scorecard?.grade === 'A' || scorecard?.grade === 'B'
      ? 'status-pill status-pill--ok'
      : scorecard?.grade === 'C'
        ? 'status-pill status-pill--loading'
        : 'status-pill status-pill--error';

  return (
    <section
      className="module-page"
      data-testid="module-page-coverage"
      aria-labelledby="coverage-page-heading"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module J</span>
          <span className="status-pill status-pill--ok">Multi-Signal Scorecard</span>
        </div>
        <h2 id="coverage-page-heading" className="module-page-title">
          Coverage
        </h2>
        <p className="module-page-description">
          Analyze line, branch, function, and module coverage with commit-to-commit comparisons.
          Coverage is never treated as the sole indicator of software quality.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="coverage-notice">
          <span>{notice}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="coverage-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="status-card" data-testid="coverage-controls-card">
        <h3 className="feature-card-title">Analyze execution coverage</h3>
        <div className="status-grid">
          <label className="auth-field">
            <span className="auth-label">Organization</span>
            <select
              className="auth-input"
              data-testid="coverage-org-select"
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
          <label className="auth-field">
            <span className="auth-label">Repository</span>
            <select
              className="auth-input"
              data-testid="coverage-repo-select"
              value={selectedRepoId}
              onChange={(e) => setSelectedRepoId(e.target.value)}
            >
              {repositories.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            <span className="auth-label">Execution</span>
            <select
              className="auth-input"
              data-testid="coverage-execution-select"
              value={selectedExecutionId}
              onChange={(e) => setSelectedExecutionId(e.target.value)}
            >
              {executions.map((exec) => (
                <option key={exec.executionId} value={exec.executionId}>
                  {exec.framework} · {exec.branch} · {exec.status}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            <span className="auth-label">Coverage adapter</span>
            <select
              className="auth-input"
              data-testid="coverage-format-select"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              <option value="coverage-py">Coverage.py</option>
              <option value="istanbul">Istanbul / LCOV</option>
              <option value="vitest-coverage">Vitest Coverage</option>
              <option value="jacoco">JaCoCo XML</option>
              <option value="go-coverage">Go Coverage</option>
            </select>
          </label>
          <label className="auth-field">
            <span className="auth-label">Commit SHA (optional)</span>
            <input
              type="text"
              className="auth-input"
              data-testid="coverage-commit-sha-input"
              value={commitSha}
              onChange={(e) => setCommitSha(e.target.value)}
              placeholder="e.g. abc1234"
            />
          </label>
        </div>
        <label className="auth-field">
          <span className="auth-label">Coverage payload (JSON, XML, LCOV, or Go coverprofile)</span>
          <textarea
            className="auth-input"
            data-testid="coverage-payload-input"
            rows={3}
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            placeholder="Paste Coverage.py JSON, Istanbul/Vitest JSON, JaCoCo XML, or Go coverprofile..."
          />
        </label>
        <div className="org-action-row">
          <button
            type="button"
            className="auth-submit-button"
            data-testid="submit-coverage-button"
            disabled={submitting || !selectedExecutionId}
            onClick={() => void handleIngestCoverage()}
          >
            {submitting ? 'Analyzing...' : 'Analyze Coverage'}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="feature-card-body">Loading coverage metrics...</p>
      ) : !latest || !scorecard ? (
        <div className="module-empty-state" data-testid="coverage-empty-state">
          <h3 className="feature-card-title">No coverage reports yet</h3>
          <p className="feature-card-body">
            Ingest a Coverage.py, Istanbul, Vitest, JaCoCo, or Go coverage report above to compute
            uncovered code hotspots and the multi-signal quality scorecard.
          </p>
        </div>
      ) : (
        <>
          <div className="status-card" data-testid="coverage-scorecard-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Multi-Signal Quality Scorecard</h3>
              <span className={scorecardPillClass} data-testid="coverage-scorecard-grade">
                Grade {scorecard.grade} · {scorecard.overallScore}/100
              </span>
            </div>
            <p className="feature-card-body" data-testid="coverage-disclaimer">
              {scorecard.disclaimer}
            </p>
            <div className="status-grid" data-testid="coverage-signals-grid">
              {scorecard.signals.map((signal) => (
                <article className="status-card" key={signal.id}>
                  <div className="status-card-header">
                    <h4 className="feature-card-title">{signal.label}</h4>
                    <span
                      className={
                        signal.status === 'strong'
                          ? 'status-pill status-pill--ok'
                          : signal.status === 'critical'
                            ? 'status-pill status-pill--error'
                            : 'status-pill status-pill--loading'
                      }
                    >
                      {signal.value}
                      {signal.unit}
                    </span>
                  </div>
                  <p className="feature-card-body">{signal.detail}</p>
                </article>
              ))}
            </div>
            {scorecard.recommendations.length > 0 && (
              <div data-testid="coverage-recommendations-list">
                <h4 className="feature-card-title">Recommendations</h4>
                <ul>
                  {scorecard.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {comparison && (
            <div className="status-card" data-testid="coverage-comparison-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">Commit-to-Commit Comparison</h3>
                <span
                  className={
                    comparison.direction === 'improved'
                      ? 'status-pill status-pill--ok'
                      : comparison.direction === 'regressed'
                        ? 'status-pill status-pill--error'
                        : 'status-pill status-pill--loading'
                  }
                  data-testid="coverage-comparison-direction"
                >
                  {comparison.direction} ({formatDelta(comparison.overallDeltaPercent)})
                </span>
              </div>
              <p className="feature-card-body">
                Comparing <strong>{comparison.previousCommitSha ?? 'previous run'}</strong> to{' '}
                <strong>{comparison.currentCommitSha ?? 'latest run'}</strong>
              </p>
              <dl className="status-meta">
                <div className="status-meta-row">
                  <dt>Line Delta</dt>
                  <dd>{formatDelta(comparison.lineDeltaPercent)}</dd>
                </div>
                <div className="status-meta-row">
                  <dt>Branch Delta</dt>
                  <dd>{formatDelta(comparison.branchDeltaPercent)}</dd>
                </div>
                <div className="status-meta-row">
                  <dt>Function Delta</dt>
                  <dd>{formatDelta(comparison.functionDeltaPercent)}</dd>
                </div>
                {typeof comparison.moduleDeltaPercent === 'number' && (
                  <div className="status-meta-row">
                    <dt>Module Delta</dt>
                    <dd>{formatDelta(comparison.moduleDeltaPercent)}</dd>
                  </div>
                )}
              </dl>
              {comparison.improvedModules && comparison.improvedModules.length > 0 && (
                <div data-testid="coverage-improved-modules">
                  <h4 className="feature-card-title">Improved modules</h4>
                  <ul>
                    {comparison.improvedModules.map((mod) => (
                      <li key={mod.module}>
                        <strong>{mod.module}</strong>: {formatDelta(mod.deltaPercent)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {comparison.regressedModules && comparison.regressedModules.length > 0 && (
                <div data-testid="coverage-regressed-modules">
                  <h4 className="feature-card-title">Regressed modules</h4>
                  <ul>
                    {comparison.regressedModules.map((mod) => (
                      <li key={mod.module}>
                        <strong>{mod.module}</strong>: {formatDelta(mod.deltaPercent)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="status-card" data-testid="coverage-metrics-card">
            <h3 className="feature-card-title">Coverage Breakdown ({latest.adapter})</h3>
            <dl className="status-meta">
              <div className="status-meta-row">
                <dt>Line Coverage</dt>
                <dd>
                  {latest.metrics.line.percent}% ({latest.metrics.line.covered}/
                  {latest.metrics.line.total})
                </dd>
              </div>
              <div className="status-meta-row">
                <dt>Branch Coverage</dt>
                <dd>
                  {latest.metrics.branch.percent}% ({latest.metrics.branch.covered}/
                  {latest.metrics.branch.total})
                </dd>
              </div>
              <div className="status-meta-row">
                <dt>Function Coverage</dt>
                <dd>
                  {latest.metrics.function.percent}% ({latest.metrics.function.covered}/
                  {latest.metrics.function.total})
                </dd>
              </div>
              <div className="status-meta-row">
                <dt>Module Coverage</dt>
                <dd>
                  {latest.metrics.module.percent}% ({latest.metrics.module.covered}/
                  {latest.metrics.module.total})
                </dd>
              </div>
            </dl>
            {latest.uncoveredCode.length > 0 && (
              <div data-testid="coverage-uncovered-list">
                <h4 className="feature-card-title">Uncovered code hotspots</h4>
                <ul>
                  {latest.uncoveredCode.slice(0, 10).map((item) => (
                    <li key={item.filePath}>
                      <strong>{item.filePath}</strong> — risk: {item.risk} · missing lines:{' '}
                      {item.uncoveredLineRanges.join(', ') || item.missingCount}
                      {item.uncoveredFunctions.length > 0
                        ? ` · uncovered functions: ${item.uncoveredFunctions.join(', ')}`
                        : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {latest.modules.length > 0 && (
            <div className="status-card" data-testid="coverage-modules-card">
              <h3 className="feature-card-title">Module-Level Coverage</h3>
              <ul>
                {latest.modules.map((mod) => (
                  <li key={mod.module}>
                    <strong>{mod.module}</strong> ({mod.filesCount} file
                    {mod.filesCount === 1 ? '' : 's'}) — Line: {mod.line.percent}% · Branch:{' '}
                    {mod.branch.percent}% · Function: {mod.function.percent}% · Uncovered lines:{' '}
                    {mod.uncoveredLinesCount}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {trends.length > 0 && (
            <div className="status-card" data-testid="coverage-trends-card">
              <h3 className="feature-card-title">Coverage Trends</h3>
              <ul>
                {trends.map((point) => (
                  <li key={point.reportId}>
                    <strong>{point.commitSha ?? point.reportId}</strong> ({point.adapter}
                    {point.branch ? ` · ${point.branch}` : ''}) — Line: {point.linePercent}% ·
                    Branch: {point.branchPercent}% · Function: {point.functionPercent}%
                    {typeof point.modulePercent === 'number'
                      ? ` · Module: ${point.modulePercent}%`
                      : ''}{' '}
                    · Scorecard: {point.grade} ({point.overallScore}/100)
                  </li>
                ))}
              </ul>
            </div>
          )}

          {reports.length > 0 && (
            <div className="status-card" data-testid="coverage-reports-card">
              <h3 className="feature-card-title">Coverage Reports History</h3>
              <ul>
                {reports.map((report) => (
                  <li key={report.id}>
                    <strong>{report.commitSha ?? report.reportId}</strong> · {report.adapter} ·{' '}
                    {report.branch} — Line: {report.metrics.line.percent}% · Branch:{' '}
                    {report.metrics.branch.percent}% · Function: {report.metrics.function.percent}%
                    · Module: {report.metrics.module.percent}% · Grade {report.scorecard.grade}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
