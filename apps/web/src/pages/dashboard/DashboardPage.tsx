import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import {
  fetchDashboardAggregate,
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
      try {
        const result = await fetchDashboardAggregate(orgId, activeFilters, signal);
        setData(result);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!currentUser || !selectedOrgId) return;
    const controller = new AbortController();
    void loadDashboard(selectedOrgId, filters, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedOrgId, filters, loadDashboard]);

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

  return (
    <section
      className="module-page"
      data-testid="module-page-dashboard"
      data-view-state={
        loading ? 'loading' : error ? 'error' : !data || !data.hasData ? 'empty' : 'filled'
      }
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module N</span>
        </div>
        <h2 className="module-page-title">Quality Dashboard</h2>
        <p className="module-page-description">
          Aggregate totals, duration, coverage, issue trends, performance, security, and PR status
          across your organization.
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
              placeholder="e.g. main"
              value={filters.branch ?? ''}
              data-testid="dashboard-branch-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, branch: e.target.value || undefined }))
              }
            />
          </label>
          <label className="form-field">
            <span>Commit SHA</span>
            <input
              type="text"
              placeholder="Commit SHA"
              value={filters.commit ?? ''}
              data-testid="dashboard-commit-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, commit: e.target.value || undefined }))
              }
            />
          </label>
          <label className="form-field">
            <span>Category</span>
            <input
              type="text"
              placeholder="e.g. runtime"
              value={filters.category ?? ''}
              data-testid="dashboard-category-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, category: e.target.value || undefined }))
              }
            />
          </label>
          <label className="form-field">
            <span>Status</span>
            <select
              value={filters.status ?? ''}
              data-testid="dashboard-status-filter"
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, status: e.target.value || undefined }))
              }
            >
              <option value="">All statuses</option>
              <option value="completed">completed</option>
              <option value="failed">failed</option>
              <option value="open">open</option>
              <option value="resolved">resolved</option>
            </select>
          </label>
        </div>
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
            data-testid="module-back-overview"
            onClick={onNavigateHome}
          >
            Back to overview
          </button>
        </div>
      </div>

      {loading ? (
        <div className="panel-card" data-testid="dashboard-loading">
          Loading dashboard metrics...
        </div>
      ) : error ? (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="dashboard-error">
          <span>{error}</span>
          <button
            type="button"
            className="auth-inline-toggle"
            onClick={() => void loadDashboard(selectedOrgId, filters)}
          >
            Retry
          </button>
        </div>
      ) : !data || !data.hasData ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">No quality data yet</h3>
          <p className="feature-card-body">
            Run test executions, failure analyses, coverage imports, performance tests, or security
            scans to populate all twelve dashboard sections.
          </p>
        </div>
      ) : (
        <div className="status-grid" data-testid="dashboard-sections-grid">
          <section className="panel-card" data-testid="dashboard-section-totals">
            <h3>1. Execution Totals</h3>
            <p>
              {data.totals.repositoriesCount} repo(s), {data.totals.executionsCount} run(s),{' '}
              {data.totals.testsTotal} test(s)
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-pass-rate">
            <h3>2. Pass / Fail Rate</h3>
            <p>
              {data.totals.passRatePercent}% pass ({data.totals.testsPassed} passed,{' '}
              {data.totals.testsFailed} failed, {data.totals.testsSkipped} skipped)
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-duration">
            <h3>3. Execution Duration</h3>
            <p>
              Avg: {data.totals.avgDurationMs} ms · Total: {data.totals.totalDurationMs} ms
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-coverage">
            <h3>4. Code Coverage</h3>
            <p>
              Line: {data.coverage.latestLinePercent ?? '—'}% · Branch:{' '}
              {data.coverage.latestBranchPercent ?? '—'}% · Function:{' '}
              {data.coverage.latestFunctionPercent ?? '—'}%
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-issues">
            <h3>5. Issue Summary</h3>
            <p>
              New (7d): {data.issues.newIssuesCount} · Open: {data.issues.openCount} · Resolved:{' '}
              {data.issues.resolvedCount} ({data.issues.confirmedCount} confirmed,{' '}
              {data.issues.aiPotentialCount} AI potential)
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-severity">
            <h3>6. Severity Breakdown</h3>
            <p>
              Critical: {data.issues.bySeverity.critical} · High: {data.issues.bySeverity.high} ·
              Medium: {data.issues.bySeverity.medium} · Low: {data.issues.bySeverity.low}
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-categories">
            <h3>7. Category Breakdown</h3>
            {data.issues.byCategory.length === 0 ? (
              <p>No categorized issues.</p>
            ) : (
              <ul>
                {data.issues.byCategory.map((c) => (
                  <li key={c.category}>
                    {c.category}: {c.count}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel-card" data-testid="dashboard-section-trends">
            <h3>8. Execution Trends</h3>
            {data.trends.length === 0 ? (
              <p>No trend points yet.</p>
            ) : (
              <ul>
                {data.trends.map((t) => (
                  <li key={t.date}>
                    {t.date}: {t.passRatePercent}% ({t.passedRuns}/{t.totalRuns})
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel-card" data-testid="dashboard-section-latest-pr">
            <h3>9. Latest PR Status</h3>
            {data.latestPrStatus ? (
              <p>
                PR #{data.latestPrStatus.prNumber} ({data.latestPrStatus.conclusion}) —{' '}
                {data.latestPrStatus.testsPassed} passed, {data.latestPrStatus.testsFailed} failed
              </p>
            ) : (
              <p>No PR check runs recorded yet.</p>
            )}
          </section>

          <section className="panel-card" data-testid="dashboard-section-recent-prs">
            <h3>10. Recent PR Checks</h3>
            {data.recentPrStatuses.length === 0 ? (
              <p>No recent pull request checks.</p>
            ) : (
              <ul>
                {data.recentPrStatuses.map((pr) => (
                  <li key={pr.id}>
                    PR #{pr.prNumber} — {pr.checkName}: {pr.conclusion}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel-card" data-testid="dashboard-section-performance">
            <h3>11. Performance Summary</h3>
            <p>
              {data.performance.runsCount} run(s) · Avg p95:{' '}
              {data.performance.avgP95LatencyMs ?? '—'} ms · Regressions:{' '}
              {data.performance.regressionsDetected}
            </p>
          </section>

          <section className="panel-card" data-testid="dashboard-section-security">
            <h3>12. Security Posture</h3>
            <p>
              {data.security.scansCount} scan(s) · {data.security.findingsCount} finding(s) ·
              Critical: {data.security.criticalFindingsCount} · Blocked:{' '}
              {data.security.blockedScansCount}
            </p>
          </section>
        </div>
      )}
    </section>
  );
}
