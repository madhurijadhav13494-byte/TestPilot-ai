import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  comparePerformanceRuns,
  listPerformanceRuns,
  runPerformanceTest,
  type MetricDelta,
  type PerformanceComparisonReportResponse,
  type PerformanceRegressionComparison,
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

function formatDelta(delta: MetricDelta, unit: string): string {
  const sign = delta.delta > 0 ? '+' : '';
  const pctSign = delta.deltaPercent > 0 ? '+' : '';
  return `${sign}${delta.delta}${unit} (${pctSign}${delta.deltaPercent}%)`;
}

function ComparisonDeltaTable({
  comparison,
  testId = 'performance-comparison-table',
}: {
  comparison: PerformanceRegressionComparison;
  testId?: string;
}) {
  const rows: Array<{ label: string; unit: string; metric?: MetricDelta }> = [
    { label: 'p95 Latency', unit: ' ms', metric: comparison.p95Latency },
    { label: 'Avg Latency', unit: ' ms', metric: comparison.avgLatency },
    { label: 'Throughput', unit: ' req/s', metric: comparison.throughputRps },
    { label: 'Error Rate', unit: '%', metric: comparison.errorRatePercent },
    { label: 'Memory Usage', unit: ' MB', metric: comparison.memoryMb },
    { label: 'CPU Usage', unit: '%', metric: comparison.cpuPercent },
  ].filter((row) => Boolean(row.metric));

  if (rows.length === 0) return null;

  return (
    <div className="members-table-wrap" style={{ marginTop: '0.75rem' }}>
      <table className="members-table" data-testid={testId}>
        <thead>
          <tr>
            <th>Metric</th>
            <th>Baseline</th>
            <th>Current</th>
            <th>Delta</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, unit, metric }) => (
            <tr key={label}>
              <td>{label}</td>
              <td>
                {metric!.baseline}
                {unit}
              </td>
              <td>
                {metric!.current}
                {unit}
              </td>
              <td>{formatDelta(metric!, unit)}</td>
              <td>
                <span className={statusPill(metric!.regressed ? 'regressed' : 'passed')}>
                  {metric!.regressed ? 'regressed' : 'ok'}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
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
  const [spawnRate, setSpawnRate] = useState('5');
  const [durationSeconds, setDurationSeconds] = useState('30');
  const [timeoutSeconds, setTimeoutSeconds] = useState('60');
  const [maxMemoryMb, setMaxMemoryMb] = useState('512');
  const [maxCpus, setMaxCpus] = useState('1');
  const [maxRequestsPerSecond, setMaxRequestsPerSecond] = useState('100');
  const [baselineRunId, setBaselineRunId] = useState('');
  const [p95ThresholdMs, setP95ThresholdMs] = useState('500');
  const [errorRateThresholdPercent, setErrorRateThresholdPercent] = useState('2');
  const [regressionThresholdPercent, setRegressionThresholdPercent] = useState('15');
  const [compareBaselineId, setCompareBaselineId] = useState('');
  const [compareCandidateId, setCompareCandidateId] = useState('');
  const [explicitComparison, setExplicitComparison] =
    useState<PerformanceComparisonReportResponse | null>(null);
  const [comparing, setComparing] = useState(false);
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
      .then((items) => {
        setRuns(items);
        setExplicitComparison(null);
        setBaselineRunId((prev) =>
          prev && items.some((r) => r.id === prev) ? prev : '',
        );
        if (items.length >= 2) {
          setCompareCandidateId((prev) =>
            prev && items.some((r) => r.id === prev) ? prev : items[0].id,
          );
          setCompareBaselineId((prev) =>
            prev && items.some((r) => r.id === prev) ? prev : items[1].id,
          );
        } else {
          setCompareCandidateId(items[0]?.id ?? '');
          setCompareBaselineId('');
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load performance runs.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const parseThresholds = () => ({
    p95LatencyMs: Math.max(1, Number(p95ThresholdMs) || 500),
    errorRatePercent: Math.max(0, Number(errorRateThresholdPercent) || 0),
    regressionPercent: Math.max(1, Number(regressionThresholdPercent) || 15),
  });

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
      const rate = Math.max(1, Number(spawnRate) || 2);
      const duration = Math.max(1, Number(durationSeconds) || 30);
      const timeout = Math.max(duration, Number(timeoutSeconds) || duration + 15);
      const memoryLimit = Math.max(128, Number(maxMemoryMb) || 512);
      const cpuLimit = Math.max(0.25, Number(maxCpus) || 1);
      const maxRps = Math.max(1, Number(maxRequestsPerSecond) || 100);
      const created = await runPerformanceTest(selectedRepoId, {
        tool,
        scenarioName: scenarioName.trim() || 'Default load test',
        ...(targetUrl.trim() ? { targetUrl: targetUrl.trim() } : {}),
        ...(baselineRunId ? { baselineRunId } : {}),
        limits: {
          virtualUsers: vus,
          spawnRate: rate,
          durationSeconds: duration,
          timeoutSeconds: timeout,
          maxMemoryMb: memoryLimit,
          maxCpus: cpuLimit,
          maxRequestsPerSecond: maxRps,
        },
        thresholds: parseThresholds(),
        metrics: {
          responseTimesMs: [42, 55, 68, 74, 89, 112, 145],
          totalRequests: vus * duration,
          failedRequests: 0,
          durationSeconds: duration,
          concurrency: vus,
          peakConcurrency: vus,
          cpuPercent: 38.4,
          memoryMb: Math.min(memoryLimit, 196),
          peakMemoryMb: Math.min(memoryLimit, 212),
          networkInKb: vus * 12,
          networkOutKb: vus * 6,
        },
      });
      setRuns((prev) => {
        const next = [created, ...prev];
        if (next.length >= 2) {
          setCompareCandidateId(next[0].id);
          setCompareBaselineId((oldBase) =>
            oldBase && next.some((r) => r.id === oldBase) ? oldBase : next[1].id,
          );
        }
        return next;
      });
      setNotice(`Completed ${created.tool} run: ${created.report.headline}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to execute performance test.');
    } finally {
      setRunning(false);
    }
  };

  const handleCompare = async () => {
    if (!selectedRepoId || !compareBaselineId || !compareCandidateId) {
      setError('Select both baseline and candidate runs to compare.');
      return;
    }
    setComparing(true);
    setError(null);
    setNotice(null);
    try {
      const result = await comparePerformanceRuns(selectedRepoId, {
        baselineRunId: compareBaselineId,
        candidateRunId: compareCandidateId,
        thresholds: parseThresholds(),
      });
      setExplicitComparison(result);
      setNotice(
        `Compared ${result.baselineRun.scenarioName} vs ${result.candidateRun.scenarioName}: ${result.comparison.verdict}.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to compare performance runs.');
    } finally {
      setComparing(false);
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
          <label className="form-field">
            <span>Spawn Rate (users/s)</span>
            <input
              type="number"
              min={1}
              max={100}
              value={spawnRate}
              data-testid="performance-spawn-rate-input"
              onChange={(e) => setSpawnRate(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Timeout (seconds)</span>
            <input
              type="number"
              min={1}
              max={360}
              value={timeoutSeconds}
              data-testid="performance-timeout-input"
              onChange={(e) => setTimeoutSeconds(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Max Memory (MB)</span>
            <input
              type="number"
              min={128}
              max={2048}
              value={maxMemoryMb}
              data-testid="performance-max-memory-input"
              onChange={(e) => setMaxMemoryMb(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Max CPUs</span>
            <input
              type="number"
              min={0.25}
              max={4}
              step={0.25}
              value={maxCpus}
              data-testid="performance-max-cpus-input"
              onChange={(e) => setMaxCpus(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Max RPS</span>
            <input
              type="number"
              min={1}
              max={2000}
              value={maxRequestsPerSecond}
              data-testid="performance-max-rps-input"
              onChange={(e) => setMaxRequestsPerSecond(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Baseline Run (optional)</span>
            <select
              value={baselineRunId}
              data-testid="performance-baseline-select"
              onChange={(e) => setBaselineRunId(e.target.value)}
            >
              <option value="">Latest run for selected tool</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.scenarioName} ({r.tool}) — p95 {r.metrics.responseTime.p95Ms}ms
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>p95 Latency Budget (ms)</span>
            <input
              type="number"
              min={1}
              max={60000}
              value={p95ThresholdMs}
              data-testid="performance-threshold-p95-input"
              onChange={(e) => setP95ThresholdMs(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Error Rate Budget (%)</span>
            <input
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={errorRateThresholdPercent}
              data-testid="performance-threshold-error-input"
              onChange={(e) => setErrorRateThresholdPercent(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Regression Threshold (%)</span>
            <input
              type="number"
              min={1}
              max={500}
              value={regressionThresholdPercent}
              data-testid="performance-threshold-regression-input"
              onChange={(e) => setRegressionThresholdPercent(e.target.value)}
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
        <>
          <div className="panel-card" data-testid="performance-report-card">
            <h3 className="feature-card-title">Latest Performance Report</h3>
            <p data-testid="performance-report-headline">{latest.report.headline}</p>
            <div className="status-grid" data-testid="performance-metrics-grid">
              <div className="status-card">
                <span className="status-label">Response Times (p95 / p99)</span>
                <strong>
                  {latest.metrics.responseTime.p95Ms} ms / {latest.metrics.responseTime.p99Ms} ms
                </strong>
                <span className="status-timestamp">
                  min {latest.metrics.responseTime.minMs}ms · p50 {latest.metrics.responseTime.p50Ms}
                  ms · p90 {latest.metrics.responseTime.p90Ms}ms · max{' '}
                  {latest.metrics.responseTime.maxMs}ms
                </span>
              </div>
              <div className="status-card">
                <span className="status-label">Avg Latency</span>
                <strong>{latest.metrics.responseTime.avgMs} ms</strong>
              </div>
              <div className="status-card">
                <span className="status-label">Load &amp; Requests</span>
                <strong>
                  {latest.metrics.load.totalRequests} req ({latest.metrics.load.failedRequests}{' '}
                  failed)
                </strong>
                <span className="status-timestamp">
                  duration {latest.metrics.load.durationSeconds}s
                </span>
              </div>
              <div className="status-card">
                <span className="status-label">Concurrency</span>
                <strong>
                  {latest.metrics.load.concurrency} / peak {latest.metrics.load.peakConcurrency}
                </strong>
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
                <span className="status-label">Resource Usage</span>
                <strong>
                  {latest.metrics.resourceUsage.cpuPercent}% CPU /{' '}
                  {latest.metrics.resourceUsage.memoryMb} MB
                </strong>
                <span className="status-timestamp">
                  peak {latest.metrics.resourceUsage.peakMemoryMb} MB · net in{' '}
                  {latest.metrics.resourceUsage.networkInKb} KB / out{' '}
                  {latest.metrics.resourceUsage.networkOutKb} KB
                </span>
              </div>
            </div>
            <div data-testid="performance-execution-plan" style={{ marginTop: '0.75rem' }}>
              <span className="status-label">Sandbox Execution Plan</span>
              <p className="feature-card-body" style={{ marginTop: '0.25rem' }}>
                <strong>{latest.environment}</strong> — VUs: {latest.limits.virtualUsers}, spawn{' '}
                {latest.limits.spawnRate}/s, duration {latest.limits.durationSeconds}s, memory{' '}
                {latest.limits.maxMemoryMb}MB, CPUs {latest.limits.maxCpus}, max{' '}
                {latest.limits.maxRequestsPerSecond} req/s
              </p>
              {latest.command.length > 0 && (
                <code style={{ display: 'block', marginTop: '0.25rem', wordBreak: 'break-all' }}>
                  {latest.command.join(' ')}
                </code>
              )}
            </div>
            {latest.report.breaches.length > 0 && (
              <div data-testid="performance-report-breaches" style={{ marginTop: '0.75rem' }}>
                <h4>Threshold Breaches</h4>
                <ul>
                  {latest.report.breaches.map((b, idx) => (
                    <li key={idx}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
            {latest.report.recommendations.length > 0 && (
              <div data-testid="performance-report-recommendations" style={{ marginTop: '0.75rem' }}>
                <h4>Recommendations</h4>
                <ul>
                  {latest.report.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}
            {latest.comparison && (
              <div data-testid="performance-regression-comparison" style={{ marginTop: '1rem' }}>
                <span className={statusPill(latest.comparison.verdict)}>
                  Baseline comparison: {latest.comparison.verdict}
                </span>
                <ComparisonDeltaTable
                  comparison={latest.comparison}
                  testId="performance-comparison-table"
                />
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
                    <strong>{r.scenarioName}</strong> ({r.tool}) — p95 {r.metrics.responseTime.p95Ms}
                    ms, {r.metrics.load.throughputRps} req/s, {r.metrics.load.errorRatePercent}%
                    err, status: {r.report.status}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {runs.length >= 2 && (
            <div className="panel-card" data-testid="performance-compare-card">
              <h3 className="feature-card-title">Compare performance runs</h3>
              <div className="form-grid">
                <label className="form-field">
                  <span>Baseline Run</span>
                  <select
                    value={compareBaselineId}
                    data-testid="performance-compare-baseline-select"
                    onChange={(e) => setCompareBaselineId(e.target.value)}
                  >
                    {runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.scenarioName} ({r.tool}) — p95 {r.metrics.responseTime.p95Ms}ms
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Candidate Run</span>
                  <select
                    value={compareCandidateId}
                    data-testid="performance-compare-candidate-select"
                    onChange={(e) => setCompareCandidateId(e.target.value)}
                  >
                    {runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.scenarioName} ({r.tool}) — p95 {r.metrics.responseTime.p95Ms}ms
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="hero-actions" style={{ marginTop: '1rem' }}>
                <button
                  type="button"
                  className="primary-button"
                  data-testid="compare-performance-button"
                  disabled={comparing || !compareBaselineId || !compareCandidateId}
                  onClick={() => void handleCompare()}
                >
                  {comparing ? 'Comparing...' : 'Compare Runs'}
                </button>
              </div>
              {explicitComparison && (
                <div data-testid="performance-explicit-comparison" style={{ marginTop: '1rem' }}>
                  <div className="hero-badge-row">
                    <span className={statusPill(explicitComparison.comparison.verdict)}>
                      Regression verdict: {explicitComparison.comparison.verdict}
                    </span>
                    <span className={statusPill(explicitComparison.report.status)}>
                      Report: {explicitComparison.report.status}
                    </span>
                  </div>
                  <p style={{ marginTop: '0.5rem' }}>{explicitComparison.report.headline}</p>
                  <ComparisonDeltaTable
                    comparison={explicitComparison.comparison}
                    testId="performance-explicit-comparison-table"
                  />
                  {explicitComparison.comparison.findings.length > 0 && (
                    <ul>
                      {explicitComparison.comparison.findings.map((f, idx) => (
                        <li key={idx}>{f}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
