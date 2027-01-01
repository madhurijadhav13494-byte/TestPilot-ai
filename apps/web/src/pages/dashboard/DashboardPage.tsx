import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import {
  fetchDashboardAggregate,
  reportDashboardTiming,
  type DashboardAggregateResponse,
  type DashboardFilters,
} from './dashboardApi';

export interface DashboardPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

type SectionViewState = 'loading' | 'error' | 'empty' | 'filled';

const TEST_CATEGORIES = [
  'unit',
  'integration',
  'api',
  'e2e',
  'regression',
  'boundary',
  'negative',
  'error-handling',
  'db-validation',
  'runtime',
  'static',
  'security',
] as const;

const DEFAULT_STATUS_OPTIONS = [
  'queued',
  'running',
  'completed',
  'failed',
  'timeout',
  'cancelled',
  'open',
  'resolved',
] as const;

function formatShortTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

function severityPillClass(severity: string): string {
  const s = severity.toLowerCase();
  if (
    s === 'critical' ||
    s === 'high' ||
    s === 'failed' ||
    s === 'failure' ||
    s === 'blocked' ||
    s === 'declining'
  ) {
    return 'status-pill status-pill--error';
  }
  if (
    s === 'medium' ||
    s === 'warning' ||
    s === 'open' ||
    s === 'queued' ||
    s === 'running' ||
    s === 'insufficient_data'
  ) {
    return 'status-pill status-pill--loading';
  }
  return 'status-pill status-pill--ok';
}

function trendDirectionLabel(direction: string): string {
  if (direction === 'improving') return 'Improving';
  if (direction === 'declining') return 'Declining';
  if (direction === 'stable') return 'Stable';
  return '1 data point';
}

interface DashboardSectionProps {
  testId: string;
  title: string;
  state: SectionViewState;
  badgeText?: string;
  loadingText: string;
  emptyText: string;
  errorMessage: string | null;
  onRetry: () => void;
  wide?: boolean;
  children: ReactNode;
}

function DashboardSection({
  testId,
  title,
  state,
  badgeText,
  loadingText,
  emptyText,
  errorMessage,
  onRetry,
  wide,
  children,
}: DashboardSectionProps) {
  const pillVariant =
    state === 'error'
      ? 'status-pill status-pill--error'
      : state === 'loading'
        ? 'status-pill status-pill--loading'
        : state === 'filled'
          ? 'status-pill status-pill--ok'
          : 'status-pill';

  return (
    <section
      className={`panel-card dashboard-section-card${wide ? ' dashboard-section-card--wide' : ''}`}
      data-testid={testId}
      data-section-state={state}
    >
      <div className="dashboard-section-header">
        <h3 className="feature-card-title">{title}</h3>
        <span className={pillVariant} data-testid={`${testId}-badge`}>
          {state === 'loading'
            ? 'Loading'
            : state === 'error'
              ? 'Error'
              : state === 'empty'
                ? 'Empty'
                : (badgeText ?? 'Active')}
        </span>
      </div>

      {state === 'loading' ? (
        <p className="feature-card-body" data-testid={`${testId}-loading`}>
          {loadingText}
        </p>
      ) : state === 'error' ? (
        <div
          className="auth-alert auth-alert--error dashboard-section-error"
          role="alert"
          data-testid={`${testId}-error`}
        >
          <span>{errorMessage ?? 'Unable to load section data.'}</span>
          <button type="button" className="auth-inline-toggle" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : state === 'empty' ? (
        <p className="feature-card-body" data-testid={`${testId}-empty`}>
          {emptyText}
        </p>
      ) : (
        <div className="dashboard-section-body" data-testid={`${testId}-content`}>
          {children}
        </div>
      )}
    </section>
  );
}

export function DashboardPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: DashboardPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [filters, setFilters] = useState<DashboardFilters>({});
  const [data, setData] = useState<DashboardAggregateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastLoadMs, setLastLoadMs] = useState<number | null>(null);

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
        setData(null);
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
      setData(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadOrgs(controller.signal);
    return () => controller.abort();
  }, [currentUser, sessionLoading, loadOrgs]);

  const loadDashboard = useCallback(
    async (orgId: string, activeFilters: DashboardFilters, signal?: AbortSignal) => {
      if (!orgId) return;
      setLoading(true);
      setError(null);
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const result = await fetchDashboardAggregate(orgId, activeFilters, signal);
        const elapsedMs = Math.max(
          0,
          Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt) * 100) /
            100,
        );
        setData(result);
        setLastLoadMs(elapsedMs);
        void reportDashboardTiming(elapsedMs);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const hasInvalidDateRange = Boolean(
    filters.fromDate && filters.toDate && filters.fromDate > filters.toDate,
  );

  useEffect(() => {
    if (!currentUser || !selectedOrgId) return;
    if (hasInvalidDateRange) {
      setError('Invalid date range: From Date must be on or before To Date.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadDashboard(selectedOrgId, filters, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedOrgId, filters, hasInvalidDateRange, loadDashboard]);

  const handleRetry = useCallback(() => {
    if (hasInvalidDateRange) {
      setError('Invalid date range: From Date must be on or before To Date.');
      return;
    }
    if (selectedOrgId) {
      void loadDashboard(selectedOrgId, filters);
    } else {
      void loadOrgs();
    }
  }, [hasInvalidDateRange, selectedOrgId, filters, loadDashboard, loadOrgs]);

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-dashboard">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module N</span>
          </div>
          <h2 className="module-page-title">Quality Dashboard</h2>
          <p className="module-page-description">
            Centralized software testing, coverage, defect, performance, security, and pull request
            analytics.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to view your quality dashboard</h3>
          <p className="feature-card-body">
            Authenticate to inspect organization-wide testing trends and filter by repository,
            branch, commit, category, status, or date.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-button"
              data-testid="dashboard-signin-cta"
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

  const repositoryItems = data?.repositoryItems ?? [];
  const generatedTests = data?.generatedTests ?? {
    runsCount: 0,
    totalCount: 0,
    approvedCount: 0,
    validCount: 0,
    items: [],
  };
  const failedTests = data?.failedTests ?? [];
  const recentIssues = data?.issues.recentIssues ?? [];
  const regression = data?.regression ?? {
    runsCount: 0,
    smartRunsCount: 0,
    fullRunsCount: 0,
    items: [],
  };
  const recentCoverageReports = data?.coverage.recentReports ?? [];
  const recentPerfRuns = data?.performance.recentRuns ?? [];
  const recentSecurityFindings = data?.security.recentFindings ?? [];
  const testHistory = data?.testHistory ?? [];
  const teamActivity = data?.teamActivity ?? [];
  const recentExecutions = data?.recentExecutions ?? [];
  const repositoryTrends = data?.repositoryTrends ?? [];

  const stateFor = (hasItems: boolean): SectionViewState => {
    if (loading) return 'loading';
    if (error) return 'error';
    if (!data || !hasItems) return 'empty';
    return 'filled';
  };

  const overviewHasData = Boolean(
    data &&
      (data.hasData ||
        data.totals.executionsCount > 0 ||
        data.issues.total > 0 ||
        data.coverage.reportsCount > 0 ||
        data.latestPrStatus !== null ||
        data.trends.length > 0 ||
        repositoryTrends.length > 0),
  );
  const repoHasData = repositoryItems.length > 0;
  const execHasData = recentExecutions.length > 0 || (data?.totals.executionsCount ?? 0) > 0;
  const genHasData = generatedTests.totalCount > 0 || generatedTests.items.length > 0;
  const failedHasData = failedTests.length > 0;
  const bugsHasData = (data?.issues.total ?? 0) > 0 || recentIssues.length > 0;
  const regHasData = regression.runsCount > 0 || regression.items.length > 0;
  const covHasData =
    (data?.coverage.reportsCount ?? 0) > 0 ||
    data?.coverage.latestLinePercent !== null && data?.coverage.latestLinePercent !== undefined;
  const perfHasData = (data?.performance.runsCount ?? 0) > 0 || recentPerfRuns.length > 0;
  const secHasData =
    (data?.security.scansCount ?? 0) > 0 ||
    (data?.security.findingsCount ?? 0) > 0 ||
    recentSecurityFindings.length > 0;
  const historyHasData = testHistory.length > 0;
  const teamHasData = teamActivity.length > 0;

  const activeFilterEntries: Array<{ key: keyof DashboardFilters; label: string; value: string }> = [];
  if (filters.repositoryId) {
    const repoName =
      data?.repositories.find((r) => r.id === filters.repositoryId)?.fullName ??
      filters.repositoryId;
    activeFilterEntries.push({ key: 'repositoryId', label: 'Repository', value: repoName });
  }
  if (filters.branch) {
    activeFilterEntries.push({ key: 'branch', label: 'Branch', value: filters.branch });
  }
  if (filters.commit) {
    activeFilterEntries.push({ key: 'commit', label: 'Commit', value: filters.commit });
  }
  if (filters.category) {
    activeFilterEntries.push({ key: 'category', label: 'Category', value: filters.category });
  }
  if (filters.status) {
    activeFilterEntries.push({ key: 'status', label: 'Status', value: filters.status });
  }
  if (filters.fromDate) {
    activeFilterEntries.push({ key: 'fromDate', label: 'From', value: filters.fromDate });
  }
  if (filters.toDate) {
    activeFilterEntries.push({ key: 'toDate', label: 'To', value: filters.toDate });
  }
  const activeFilterCount = activeFilterEntries.length;

  const branchOptions = data?.filterOptions?.branches ?? [];
  const commitOptions = data?.filterOptions?.commits ?? [];
  const categoryOptions = Array.from(
    new Set<string>([...TEST_CATEGORIES, ...(data?.filterOptions?.categories ?? [])]),
  );
  const statusOptions = Array.from(
    new Set<string>([...DEFAULT_STATUS_OPTIONS, ...(data?.filterOptions?.statuses ?? [])]),
  );

  return (
    <section
      className="module-page"
      data-testid="module-page-dashboard"
      data-screen-state={
        loading ? 'loading' : error ? 'error' : !data || !data.hasData ? 'empty' : 'filled'
      }
      data-view-state={
        loading ? 'loading' : error ? 'error' : !data || !data.hasData ? 'empty' : 'filled'
      }
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module N</span>
          {lastLoadMs !== null && (
            <span
              className={lastLoadMs <= 3000 ? 'status-pill status-pill--ok' : 'status-pill status-pill--error'}
              data-testid="dashboard-load-time"
            >
              {lastLoadMs} ms · SLA ≤ 3000 ms p95
            </span>
          )}
          {activeFilterCount > 0 && (
            <span className="status-pill status-pill--ok" data-testid="dashboard-active-filters">
              {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'} active
            </span>
          )}
        </div>
        <h2 className="module-page-title">Quality Dashboard</h2>
        <p className="module-page-description">
          Aggregate totals, repositories, executions, generated tests, failures, bug reports,
          regression analysis, coverage, performance, security, history, and team activity.
        </p>
      </div>

      <div className="panel-card" data-testid="dashboard-filters-card">
        <h3 className="feature-card-title">Filters</h3>
        <div className="form-grid">
          <label className="form-field">
            <span>Organization</span>
            <select
              value={selectedOrgId}
              data-testid="dashboard-org-select"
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
              value={filters.repositoryId ?? ''}
              data-testid="dashboard-repo-filter"
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  repositoryId: e.target.value || undefined,
                }))
              }
            >
              <option value="">All repositories</option>
              {(data?.repositories ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Branch</span>
            <input
              type="text"
              list="dashboard-branch-options"
              placeholder="e.g. main"
              value={filters.branch ?? ''}
              data-testid="dashboard-branch-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, branch: e.target.value || undefined }))
              }
            />
            <datalist id="dashboard-branch-options">
              {branchOptions.map((branch) => (
                <option key={branch} value={branch} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Commit SHA</span>
            <input
              type="text"
              list="dashboard-commit-options"
              placeholder="Commit SHA"
              value={filters.commit ?? ''}
              data-testid="dashboard-commit-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, commit: e.target.value || undefined }))
              }
            />
            <datalist id="dashboard-commit-options">
              {commitOptions.map((commit) => (
                <option key={commit} value={commit} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Test Category</span>
            <input
              type="text"
              list="dashboard-category-options"
              placeholder="e.g. unit, api, runtime"
              value={filters.category ?? ''}
              data-testid="dashboard-category-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, category: e.target.value || undefined }))
              }
            />
            <datalist id="dashboard-category-options">
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </label>
          <label className="form-field">
            <span>Execution Status</span>
            <select
              value={filters.status ?? ''}
              data-testid="dashboard-status-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, status: e.target.value || undefined }))
              }
            >
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>From Date</span>
            <input
              type="date"
              value={filters.fromDate ?? ''}
              data-testid="dashboard-from-date-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, fromDate: e.target.value || undefined }))
              }
            />
          </label>
          <label className="form-field">
            <span>To Date</span>
            <input
              type="date"
              value={filters.toDate ?? ''}
              data-testid="dashboard-to-date-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, toDate: e.target.value || undefined }))
              }
            />
          </label>
        </div>
        {hasInvalidDateRange && (
          <div
            className="auth-alert auth-alert--error"
            role="alert"
            data-testid="dashboard-filter-error"
            style={{ marginTop: '0.75rem' }}
          >
            <span>Invalid date range: From Date must be on or before To Date.</span>
          </div>
        )}
        {activeFilterEntries.length > 0 && (
          <div
            className="dashboard-filter-chips"
            data-testid="dashboard-active-filter-chips"
            aria-label="Active filters"
          >
            {activeFilterEntries.map((entry) => (
              <span key={entry.key} className="dashboard-filter-chip">
                <span>
                  {entry.label}: <strong>{entry.value}</strong>
                </span>
                <button
                  type="button"
                  className="dashboard-filter-chip-remove"
                  aria-label={`Remove ${entry.label} filter`}
                  data-testid={`dashboard-clear-filter-${entry.key}`}
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      [entry.key]: undefined,
                    }))
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="hero-actions" style={{ marginTop: '0.75rem' }}>
          <button
            type="button"
            className="refresh-button"
            data-testid="dashboard-clear-filters"
            onClick={() => setFilters({})}
          >
            Reset Filters
          </button>
          <button
            type="button"
            className="refresh-button"
            data-testid="dashboard-refresh-button"
            onClick={handleRetry}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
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

      {loading && (
        <div className="panel-card" data-testid="dashboard-loading">
          Loading dashboard metrics...
        </div>
      )}

      {!loading && error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="dashboard-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={handleRetry}>
            Retry
          </button>
        </div>
      )}

      <div className="dashboard-sections-grid" data-testid="dashboard-sections-grid">
        {/* 1. Overview (Story 8.2 metrics) */}
        <DashboardSection
          testId="dashboard-section-overview"
          title="1. Overview"
          state={stateFor(overviewHasData)}
          badgeText={data ? `${data.totals.passRatePercent}% pass` : undefined}
          loadingText="Loading overview metrics..."
          emptyText="No quality metrics yet. Run executions, coverage imports, performance tests, or security scans to populate overview KPIs."
          errorMessage={error}
          onRetry={handleRetry}
          wide
        >
          {data && (
            <>
              <div className="dashboard-kpi-grid">
                <div className="dashboard-kpi-card" data-testid="dashboard-section-totals">
                  <span className="dashboard-kpi-label">Totals</span>
                  <strong className="dashboard-kpi-value">{data.totals.testsTotal} tests</strong>
                  <span className="dashboard-kpi-meta">
                    {data.totals.repositoriesCount} repo(s) · {data.totals.executionsCount} run(s)
                  </span>
                </div>
                <div className="dashboard-kpi-card" data-testid="dashboard-section-pass-rate">
                  <span className="dashboard-kpi-label">Pass / Fail / Skip</span>
                  <strong className="dashboard-kpi-value">{data.totals.passRatePercent}%</strong>
                  <span className="dashboard-kpi-meta">
                    {data.totals.testsPassed} passed · {data.totals.testsFailed} failed ·{' '}
                    {data.totals.testsSkipped} skipped
                  </span>
                </div>
                <div className="dashboard-kpi-card" data-testid="dashboard-section-duration">
                  <span className="dashboard-kpi-label">Duration</span>
                  <strong className="dashboard-kpi-value">{data.totals.avgDurationMs} ms</strong>
                  <span className="dashboard-kpi-meta">Total: {data.totals.totalDurationMs} ms</span>
                </div>
                <div className="dashboard-kpi-card" data-testid="dashboard-overview-coverage">
                  <span className="dashboard-kpi-label">Coverage</span>
                  <strong className="dashboard-kpi-value">
                    {data.coverage.latestLinePercent ?? '—'}%
                  </strong>
                  <span className="dashboard-kpi-meta">
                    Branch: {data.coverage.latestBranchPercent ?? '—'}% · Fn:{' '}
                    {data.coverage.latestFunctionPercent ?? '—'}%
                  </span>
                </div>
                <div className="dashboard-kpi-card" data-testid="dashboard-overview-issues">
                  <span className="dashboard-kpi-label">New / Resolved Issues</span>
                  <strong className="dashboard-kpi-value">
                    {data.issues.newIssuesCount} / {data.issues.resolvedCount}
                  </strong>
                  <span className="dashboard-kpi-meta">
                    Newly detected: {data.issues.newIssuesCount} · Resolved:{' '}
                    {data.issues.resolvedCount} · Open: {data.issues.openCount}
                  </span>
                </div>
                <div className="dashboard-kpi-card" data-testid="dashboard-section-latest-pr">
                  <span className="dashboard-kpi-label">Latest PR Status</span>
                  {data.latestPrStatus ? (
                    <>
                      <strong className="dashboard-kpi-value">
                        PR #{data.latestPrStatus.prNumber} ({data.latestPrStatus.conclusion})
                      </strong>
                      <span className="dashboard-kpi-meta">
                        {data.latestPrStatus.testsPassed} passed ·{' '}
                        {data.latestPrStatus.testsFailed} failed ·{' '}
                        {data.latestPrStatus.testsSkipped} skipped
                        {data.latestPrStatus.coveragePercent !== null
                          ? ` · ${data.latestPrStatus.coveragePercent}% cov`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong className="dashboard-kpi-value">None</strong>
                      <span className="dashboard-kpi-meta">No PR check runs yet</span>
                    </>
                  )}
                </div>
              </div>

              <div className="dashboard-overview-subgrid">
                <div data-testid="dashboard-section-trends">
                  <h4 className="dashboard-subheading">Quality Trends</h4>
                  {data.trends.length === 0 ? (
                    <p className="feature-card-body">No trend points recorded yet.</p>
                  ) : (
                    <ul className="dashboard-list">
                      {data.trends.map((t) => (
                        <li key={t.date} className="dashboard-list-item dashboard-trend-item">
                          <div className="dashboard-trend-row">
                            <span>{t.date}</span>
                            <span>
                              {t.passRatePercent}% ({t.passedRuns}/{t.totalRuns} runs passed)
                            </span>
                          </div>
                          <div className="dashboard-trend-bar-track" aria-hidden="true">
                            <div
                              className="dashboard-trend-bar-fill"
                              style={{ width: `${Math.max(0, Math.min(100, t.passRatePercent))}%` }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div data-testid="dashboard-section-repository-trends">
                  <h4 className="dashboard-subheading">Repository Quality Trends</h4>
                  {repositoryTrends.length === 0 ? (
                    <p className="feature-card-body">No repository trend data recorded yet.</p>
                  ) : (
                    <ul className="dashboard-list">
                      {repositoryTrends.slice(0, 6).map((repoTrend) => (
                        <li
                          key={repoTrend.repositoryId}
                          className="dashboard-list-item dashboard-trend-item"
                        >
                          <div className="dashboard-trend-row">
                            <strong>{repoTrend.fullName}</strong>
                            <span className={severityPillClass(repoTrend.trendDirection)}>
                              {trendDirectionLabel(repoTrend.trendDirection)}
                            </span>
                          </div>
                          <div className="dashboard-item-meta">
                            Pass rate: {repoTrend.passRatePercent}% ({repoTrend.testsPassed} passed ·{' '}
                            {repoTrend.testsFailed} failed · {repoTrend.testsSkipped} skipped) · Avg:{' '}
                            {repoTrend.avgDurationMs} ms · Cov:{' '}
                            {repoTrend.latestCoveragePercent ?? '—'}%
                            {repoTrend.latestPrNumber !== null
                              ? ` · PR #${repoTrend.latestPrNumber}: ${repoTrend.latestPrConclusion}`
                              : ''}
                          </div>
                          <div className="dashboard-trend-bar-track" aria-hidden="true">
                            <div
                              className="dashboard-trend-bar-fill"
                              style={{
                                width: `${Math.max(0, Math.min(100, repoTrend.passRatePercent))}%`,
                              }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4 className="dashboard-subheading">Recent PR Checks</h4>
                  {data.recentPrStatuses.length === 0 ? (
                    <p className="feature-card-body">No recent PR checks recorded.</p>
                  ) : (
                    <ul className="dashboard-list">
                      {data.recentPrStatuses.slice(0, 5).map((pr) => (
                        <li key={pr.id} className="dashboard-list-item">
                          <span>
                            PR #{pr.prNumber} — {pr.checkName}
                          </span>
                          <span className={severityPillClass(pr.conclusion)}>{pr.conclusion}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </DashboardSection>

        {/* 2. Repositories */}
        <DashboardSection
          testId="dashboard-section-repositories"
          title="2. Repositories"
          state={stateFor(repoHasData)}
          badgeText={`${repositoryItems.length} repo(s)`}
          loadingText="Loading connected repositories..."
          emptyText="No connected repositories match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <ul className="dashboard-list">
            {repositoryItems.map((repo) => (
              <li key={repo.id} className="dashboard-list-item">
                <div>
                  <strong>{repo.fullName}</strong>
                  <div className="dashboard-item-meta">
                    Branch: {repo.defaultBranch} · {repo.executionsCount} run(s) ·{' '}
                    {repo.openIssuesCount} open issue(s)
                  </div>
                </div>
                <span className={severityPillClass(repo.syncStatus)}>{repo.syncStatus}</span>
              </li>
            ))}
          </ul>
        </DashboardSection>

        {/* 3. Executions */}
        <DashboardSection
          testId="dashboard-section-executions"
          title="3. Executions"
          state={stateFor(execHasData)}
          badgeText={`${data?.totals.executionsCount ?? 0} run(s)`}
          loadingText="Loading test executions..."
          emptyText="No test executions match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <ul className="dashboard-list">
            {recentExecutions.slice(0, 8).map((exec) => (
              <li key={exec.id} className="dashboard-list-item">
                <div>
                  <strong>{exec.framework}</strong>
                  <div className="dashboard-item-meta">
                    {exec.branch}
                    {exec.commitSha ? ` @ ${exec.commitSha.slice(0, 7)}` : ''} · {exec.durationMs} ms
                  </div>
                </div>
                <span className={severityPillClass(exec.status)}>{exec.status}</span>
              </li>
            ))}
          </ul>
        </DashboardSection>

        {/* 4. Generated Tests */}
        <DashboardSection
          testId="dashboard-section-generated-tests"
          title="4. Generated Tests"
          state={stateFor(genHasData)}
          badgeText={`${generatedTests.totalCount} test(s)`}
          loadingText="Loading generated tests..."
          emptyText="No generated test cases match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <p className="dashboard-item-meta">
            {generatedTests.runsCount} batch(es) · {generatedTests.approvedCount} approved ·{' '}
            {generatedTests.validCount} valid
          </p>
          <ul className="dashboard-list">
            {generatedTests.items.slice(0, 6).map((tc) => (
              <li key={tc.id} className="dashboard-list-item">
                <div>
                  <strong>{tc.title}</strong>
                  <div className="dashboard-item-meta">
                    {tc.category} · {tc.framework} · {tc.filePath || tc.language}
                  </div>
                </div>
                <span className={severityPillClass(tc.status)}>{tc.status}</span>
              </li>
            ))}
          </ul>
        </DashboardSection>

        {/* 5. Failed Tests */}
        <DashboardSection
          testId="dashboard-section-failed-tests"
          title="5. Failed Tests"
          state={stateFor(failedHasData)}
          badgeText={`${failedTests.length} failed`}
          loadingText="Loading failed tests..."
          emptyText="No failed tests match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <ul className="dashboard-list">
            {failedTests.slice(0, 6).map((ft) => (
              <li key={ft.id} className="dashboard-list-item">
                <div>
                  <strong>{ft.testName}</strong>
                  <div className="dashboard-item-meta">
                    {ft.branch} · {ft.file || 'unknown file'} · {ft.errorMessage}
                  </div>
                </div>
                <span className="status-pill status-pill--error">{ft.durationMs} ms</span>
              </li>
            ))}
          </ul>
        </DashboardSection>

        {/* 6. Bug Reports */}
        <DashboardSection
          testId="dashboard-section-bug-reports"
          title="6. Bug Reports"
          state={stateFor(bugsHasData)}
          badgeText={`${data?.issues.total ?? 0} issue(s)`}
          loadingText="Loading bug reports..."
          emptyText="No bug reports match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          {data && (
            <>
              <p className="dashboard-item-meta">
                Critical: {data.issues.bySeverity.critical} · High: {data.issues.bySeverity.high} ·
                Medium: {data.issues.bySeverity.medium} · Low: {data.issues.bySeverity.low}
              </p>
              <ul className="dashboard-list">
                {recentIssues.slice(0, 6).map((issue) => (
                  <li key={issue.id} className="dashboard-list-item">
                    <div>
                      <strong>{issue.title}</strong>
                      <div className="dashboard-item-meta">
                        {issue.category} · {issue.status} · {issue.filePath || issue.kind}
                      </div>
                    </div>
                    <span className={severityPillClass(issue.severity)}>{issue.severity}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DashboardSection>

        {/* 7. Regression Analysis */}
        <DashboardSection
          testId="dashboard-section-regression"
          title="7. Regression Analysis"
          state={stateFor(regHasData)}
          badgeText={`${regression.runsCount} selection(s)`}
          loadingText="Loading regression analysis..."
          emptyText="No regression selections match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <p className="dashboard-item-meta">
            Smart: {regression.smartRunsCount} · Full suite: {regression.fullRunsCount}
          </p>
          <ul className="dashboard-list">
            {regression.items.slice(0, 6).map((reg) => (
              <li key={reg.id} className="dashboard-list-item">
                <div>
                  <strong>
                    {reg.baseRef} → {reg.headRef}
                  </strong>
                  <div className="dashboard-item-meta">
                    Selected {reg.selectedCount}/{reg.fullSuiteCount} test(s)
                  </div>
                </div>
                <span className="status-pill status-pill--ok">{reg.mode}</span>
              </li>
            ))}
          </ul>
        </DashboardSection>

        {/* 8. Coverage */}
        <DashboardSection
          testId="dashboard-section-coverage"
          title="8. Coverage"
          state={stateFor(covHasData)}
          badgeText={`${data?.coverage.latestLinePercent ?? '—'}% line`}
          loadingText="Loading code coverage..."
          emptyText="No coverage reports match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          {data && (
            <>
              <p className="dashboard-item-meta">
                Line: {data.coverage.latestLinePercent ?? '—'}% · Branch:{' '}
                {data.coverage.latestBranchPercent ?? '—'}% · Function:{' '}
                {data.coverage.latestFunctionPercent ?? '—'}%
              </p>
              <ul className="dashboard-list">
                {recentCoverageReports.slice(0, 6).map((cov) => (
                  <li key={cov.id} className="dashboard-list-item">
                    <div>
                      <strong>{cov.adapter}</strong>
                      <div className="dashboard-item-meta">
                        {cov.branch}
                        {cov.commitSha ? ` @ ${cov.commitSha.slice(0, 7)}` : ''}
                      </div>
                    </div>
                    <span className="status-pill status-pill--ok">
                      {cov.linePercent ?? '—'}%
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DashboardSection>

        {/* 9. Performance Reports */}
        <DashboardSection
          testId="dashboard-section-performance"
          title="9. Performance Reports"
          state={stateFor(perfHasData)}
          badgeText={`${data?.performance.runsCount ?? 0} run(s)`}
          loadingText="Loading performance reports..."
          emptyText="No performance test runs match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          {data && (
            <>
              <p className="dashboard-item-meta">
                Avg p95: {data.performance.avgP95LatencyMs ?? '—'} ms · Throughput:{' '}
                {data.performance.avgThroughputRps ?? '—'} rps · Regressions:{' '}
                {data.performance.regressionsDetected}
              </p>
              <ul className="dashboard-list">
                {recentPerfRuns.slice(0, 6).map((run) => (
                  <li key={run.id} className="dashboard-list-item">
                    <div>
                      <strong>{run.scenarioName}</strong>
                      <div className="dashboard-item-meta">
                        {run.tool} · {run.branch} · p95 {run.p95LatencyMs ?? '—'} ms ·{' '}
                        {run.throughputRps ?? '—'} rps
                      </div>
                    </div>
                    <span
                      className={
                        run.hasRegression
                          ? 'status-pill status-pill--error'
                          : severityPillClass(run.status)
                      }
                    >
                      {run.hasRegression ? 'regression' : run.status}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DashboardSection>

        {/* 10. Security Findings */}
        <DashboardSection
          testId="dashboard-section-security"
          title="10. Security Findings"
          state={stateFor(secHasData)}
          badgeText={`${data?.security.findingsCount ?? 0} finding(s)`}
          loadingText="Loading security findings..."
          emptyText="No security scans or findings match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          {data && (
            <>
              <p className="dashboard-item-meta">
                {data.security.scansCount} scan(s) · Critical: {data.security.criticalFindingsCount}{' '}
                · Blocked: {data.security.blockedScansCount} · Risk:{' '}
                {data.security.latestRiskScore ?? '—'}
              </p>
              <ul className="dashboard-list">
                {recentSecurityFindings.slice(0, 6).map((f) => (
                  <li key={f.id} className="dashboard-list-item">
                    <div>
                      <strong>{f.title}</strong>
                      <div className="dashboard-item-meta">
                        {f.scanner} · {f.category}
                        {f.cveId ? ` · ${f.cveId}` : ''}
                      </div>
                    </div>
                    <span className={severityPillClass(f.severity)}>{f.severity}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DashboardSection>

        {/* 11. Test History */}
        <DashboardSection
          testId="dashboard-section-test-history"
          title="11. Test History"
          state={stateFor(historyHasData)}
          badgeText={`${testHistory.length} event(s)`}
          loadingText="Loading test history..."
          emptyText="No execution history events match the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <ul className="dashboard-list">
            {testHistory.slice(0, 8).map((ev) => (
              <li key={ev.id} className="dashboard-list-item">
                <div>
                  <strong>{ev.eventType}</strong>
                  <div className="dashboard-item-meta">
                    {ev.message} · {ev.actorType} · {formatShortTime(ev.createdAt)}
                  </div>
                </div>
                <span className={severityPillClass(ev.status)}>{ev.status}</span>
              </li>
            ))}
          </ul>
        </DashboardSection>

        {/* 12. Team Activity */}
        <DashboardSection
          testId="dashboard-section-team-activity"
          title="12. Team Activity"
          state={stateFor(teamHasData)}
          badgeText={`${teamActivity.length} event(s)`}
          loadingText="Loading team activity..."
          emptyText="No team activity matches the active filters."
          errorMessage={error}
          onRetry={handleRetry}
        >
          <ul className="dashboard-list">
            {teamActivity.slice(0, 8).map((item) => (
              <li key={item.id} className="dashboard-list-item">
                <div>
                  <strong>{item.title}</strong>
                  <div className="dashboard-item-meta">
                    {item.actor} · {item.detail} · {formatShortTime(item.timestamp)}
                  </div>
                </div>
                <span className="status-pill">{item.type.replace('_', ' ')}</span>
              </li>
            ))}
          </ul>
        </DashboardSection>
      </div>
    </section>
  );
}
