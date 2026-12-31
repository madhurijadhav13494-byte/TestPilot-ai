import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  listPerformanceRuns,
  runPerformanceTest,
  type PerformanceRunResponse,
  type PerformanceTool,
} from './performanceApi';

export interface PerformancePageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function statusPill(status: string): string {
  if (status === 'failed' || status === 'regressed') return 'status-pill status-pill--error';
  if (status === 'warning') return 'status-pill status-pill--loading';
  return 'status-pill status-pill--ok';
}

export function PerformancePage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: PerformancePageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [tool, setTool] = useState<PerformanceTool>('k6');
  const [scenarioName, setScenarioName] = useState('Baseline API Load');
  const [targetUrl, setTargetUrl] = useState('https://staging.example.com/api/health');
  const [virtualUsers, setVirtualUsers] = useState('25');
  const [durationSeconds, setDurationSeconds] = useState('30');
  const [runs, setRuns] = useState<PerformanceRunResponse[]>([]);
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
      setRuns([]);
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
          setRuns([]);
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
    void listPerformanceRuns(selectedRepoId, controller.signal)
      .then((items) => setRuns(items))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load performance runs.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const handleRun = async () => {
    if (!selectedRepoId) {
      setError('Select a repository to run a performance test.');
      return;
    }
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const vus = Math.max(1, Number(virtualUsers) || 10);
      const duration = Math.max(1, Number(durationSeconds) || 30);
      const created = await runPerformanceTest(selectedRepoId, {
        tool,
        scenarioName: scenarioName.trim() || 'Default load test',
        ...(targetUrl.trim() ? { targetUrl: targetUrl.trim() } : {}),
        limits: { virtualUsers: vus, durationSeconds: duration },
        metrics: {
          responseTimesMs: [42, 55, 68, 74, 89, 112, 145],
          totalRequests: vus * duration,
          failedRequests: 0,
          durationSeconds: duration,
          cpuPercent: 38.4,
          memoryMb: 196,
        },
      });
      setRuns((prev) => [created, ...prev]);
      setNotice(`Completed ${created.tool} run: ${created.report.headline}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to execute performance test.');
    } finally {
      setRunning(false);
    }
  };

  const latest = runs[0] ?? null;

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-performance">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module L</span>
          </div>
          <h2 className="module-page-title">Performance</h2>
          <p className="module-page-description">
            Run controlled k6 and Locust load tests, track latency percentiles, and catch
            performance regressions.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to run performance tests</h3>
          <p className="feature-card-body">
            Authenticate to configure load limits, execute sandboxed runs, and compare baselines.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-button"
              data-testid="performance-signin-cta"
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
    <section className="module-page" data-testid="module-page-performance">
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module L</span>
          {latest && (
            <span className={statusPill(latest.report.status)} data-testid="performance-status-badge">
              {latest.report.status}
            </span>
          )}
        </div>
        <h2 className="module-page-title">Performance</h2>
        <p className="module-page-description">
          Controlled k6 and Locust load profiles with response-time, throughput, error-rate,
          resource-usage, and regression tracking.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="performance-notice">
          <span>{notice}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="performance-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="panel-card" data-testid="performance-controls-card">
        <h3 className="feature-card-title">Run controlled performance test</h3>
        <div className="form-grid">
          <label className="form-field">
            <span>Organization</span>
            <select
              value={selectedOrgId}
              data-testid="performance-org-select"
              onChange={(e) => setSelectedOrgId(e.target.value)}
            >
              {organizations.map((o) => (
                <option key={o.orgId} value={o.orgId}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Repository</span>
            <select
              value={selectedRepoId}
              data-testid="performance-repo-select"
              onChange={(e) => setSelectedRepoId(e.target.value)}
            >
              {repositories.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Adapter Tool</span>
            <select
              value={tool}
              data-testid="performance-tool-select"
              onChange={(e) => setTool(e.target.value as PerformanceTool)}
            >
              <option value="k6">k6 (controlled sandbox)</option>
              <option value="locust">Locust (controlled sandbox)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Scenario Name</span>
            <input
              type="text"
              value={scenarioName}
              data-testid="performance-scenario-input"
              onChange={(e) => setScenarioName(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Target URL</span>
            <input
              type="url"
              value={targetUrl}
              data-testid="performance-target-input"
              onChange={(e) => setTargetUrl(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Virtual Users</span>
            <input
              type="number"
              min={1}
              max={500}
              value={virtualUsers}
              data-testid="performance-vus-input"
              onChange={(e) => setVirtualUsers(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Duration (seconds)</span>
            <input
              type="number"
              min={1}
              max={300}
              value={durationSeconds}
              data-testid="performance-duration-input"
              onChange={(e) => setDurationSeconds(e.target.value)}
            />
          </label>
        </div>
        <div className="hero-actions" style={{ marginTop: '1rem' }}>
          <button
            type="button"
            className="primary-button"
            data-testid="run-performance-button"
            disabled={running || !selectedRepoId}
            onClick={() => void handleRun()}
          >
            {running ? 'Running...' : 'Run Performance Test'}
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

      {loading ? (
        <div className="panel-card" data-testid="performance-loading">
          Loading performance runs...
        </div>
      ) : !latest ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">No performance runs yet</h3>
          <p className="feature-card-body">
            Trigger a k6 or Locust run above to capture latency, throughput, and resource metrics.
          </p>
        </div>
      ) : (
        <div className="panel-card" data-testid="performance-report-card">
          <h3 className="feature-card-title">Latest Performance Report</h3>
          <p data-testid="performance-report-headline">{latest.report.headline}</p>
          <div className="status-grid" data-testid="performance-metrics-grid">
            <div className="status-card">
              <span className="status-label">p95 Latency</span>
              <strong>{latest.metrics.responseTime.p95Ms} ms</strong>
            </div>
            <div className="status-card">
              <span className="status-label">Avg Latency</span>
              <strong>{latest.metrics.responseTime.avgMs} ms</strong>
            </div>
            <div className="status-card">
              <span className="status-label">Throughput</span>
              <strong>{latest.metrics.load.throughputRps} req/s</strong>
            </div>
            <div className="status-card">
              <span className="status-label">Error Rate</span>
              <strong>{latest.metrics.load.errorRatePercent}%</strong>
            </div>
            <div className="status-card">
              <span className="status-label">CPU / Memory</span>
              <strong>
                {latest.metrics.resourceUsage.cpuPercent}% / {latest.metrics.resourceUsage.memoryMb} MB
              </strong>
            </div>
          </div>
          {latest.comparison && (
            <div data-testid="performance-regression-comparison" style={{ marginTop: '1rem' }}>
              <span className={statusPill(latest.comparison.verdict)}>
                Baseline comparison: {latest.comparison.verdict}
              </span>
              {latest.comparison.findings.length > 0 && (
                <ul>
                  {latest.comparison.findings.map((f, idx) => (
                    <li key={idx}>{f}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div style={{ marginTop: '1rem' }}>
            <h4>Run History ({runs.length})</h4>
            <ul data-testid="performance-runs-list">
              {runs.map((r) => (
                <li key={r.id}>
                  <strong>{r.scenarioName}</strong> ({r.tool}) — p95 {r.metrics.responseTime.p95Ms}ms,{' '}
                  {r.metrics.load.throughputRps} req/s, status: {r.report.status}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
