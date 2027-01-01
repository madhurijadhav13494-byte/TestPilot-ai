import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import {
  downloadExecutionReport,
  fetchLatestWeeklyReport,
  fetchNotifications,
  fetchNotificationSettings,
  fetchWeeklyReports,
  generateWeeklyReport,
  searchExecutionHistory,
  triggerExecutionPrSummary,
  updateMyNotificationSubscription,
  updateNotificationSettings,
  type ExecutionHistoryFilters,
  type ExecutionHistoryItem,
  type NotificationLogEntry,
  type NotificationSettingsResponse,
  type ReportFormat,
  type WeeklyQualityReport,
} from './reportsApi';

const HISTORY_PAGE_SIZE = 25;
const WEEKDAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export interface ReportsPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

function statusPillClass(status: string): string {
  const s = status.toLowerCase();
  if (s === 'failed' || s === 'timeout' || s === 'error') {
    return 'status-pill status-pill--error';
  }
  if (s === 'queued' || s === 'running' || s === 'skipped' || s === 'cancelled') {
    return 'status-pill status-pill--loading';
  }
  return 'status-pill status-pill--ok';
}

function triggerBrowserDownload(filename: string, blob: Blob): void {
  if (typeof URL.createObjectURL !== 'function') return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(objectUrl);
}

export function ReportsPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: ReportsPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Searchable execution history
  const [queryInput, setQueryInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [frameworkFilter, setFrameworkFilter] = useState('');
  const [prNumberFilter, setPrNumberFilter] = useState('');
  const [fromDateFilter, setFromDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<ExecutionHistoryFilters>({
    limit: HISTORY_PAGE_SIZE,
    offset: 0,
  });
  const [executions, setExecutions] = useState<ExecutionHistoryItem[]>([]);
  const [totalExecutions, setTotalExecutions] = useState(0);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [prSummaryExecId, setPrSummaryExecId] = useState<string | null>(null);
  const [prSummaryNumberInput, setPrSummaryNumberInput] = useState('');
  const [sendingPrSummaryId, setSendingPrSummaryId] = useState<string | null>(null);

  // Weekly quality report
  const [weeklyReport, setWeeklyReport] = useState<WeeklyQualityReport | null>(null);
  const [weeklyReportsHistory, setWeeklyReportsHistory] = useState<WeeklyQualityReport[]>([]);
  const [generatingWeekly, setGeneratingWeekly] = useState(false);

  // Notifications & settings
  const [settings, setSettings] = useState<NotificationSettingsResponse | null>(null);
  const [notifications, setNotifications] = useState<NotificationLogEntry[]>([]);
  const [notificationEventFilter, setNotificationEventFilter] = useState<
    '' | NotificationLogEntry['eventType']
  >('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPersonal, setSavingPersonal] = useState(false);

  const selectedOrg = organizations.find((org) => org.orgId === selectedOrgId) ?? null;
  const isAdmin = selectedOrg?.role === 'admin';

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
      setExecutions([]);
      setWeeklyReport(null);
      setWeeklyReportsHistory([]);
      setSettings(null);
      setNotifications([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadOrgs(controller.signal);
    return () => controller.abort();
  }, [currentUser, sessionLoading, loadOrgs]);

  const loadReportsData = useCallback(
    async (
      orgId: string,
      filters: ExecutionHistoryFilters,
      eventType: '' | NotificationLogEntry['eventType'],
      signal?: AbortSignal,
    ) => {
      if (!orgId) return;
      setLoading(true);
      setError(null);
      try {
        const [historyRes, weeklyRes, weeklyListRes, settingsRes, notificationsRes] =
          await Promise.all([
            searchExecutionHistory(orgId, filters, signal),
            fetchLatestWeeklyReport(orgId, signal),
            fetchWeeklyReports(orgId, signal),
            fetchNotificationSettings(orgId, signal),
            fetchNotifications(orgId, signal, eventType || undefined),
          ]);
        setExecutions(historyRes.executions);
        setTotalExecutions(historyRes.total);
        setWeeklyReport(weeklyRes.report);
        setWeeklyReportsHistory(weeklyListRes.reports);
        setSettings(settingsRes);
        setNotifications(notificationsRes.notifications);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load reports data.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!currentUser || !selectedOrgId) return;
    const controller = new AbortController();
    void loadReportsData(selectedOrgId, appliedFilters, notificationEventFilter, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedOrgId, appliedFilters, notificationEventFilter, loadReportsData]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedPr = prNumberFilter.trim() ? Number(prNumberFilter.trim()) : undefined;
    setAppliedFilters({
      q: queryInput.trim() || undefined,
      status: statusFilter || undefined,
      branch: branchFilter.trim() || undefined,
      framework: frameworkFilter.trim() || undefined,
      prNumber:
        parsedPr !== undefined && Number.isInteger(parsedPr) && parsedPr >= 1
          ? parsedPr
          : undefined,
      fromDate: fromDateFilter || undefined,
      toDate: toDateFilter || undefined,
      limit: HISTORY_PAGE_SIZE,
      offset: 0,
    });
  };

  const handleResetFilters = () => {
    setQueryInput('');
    setStatusFilter('');
    setBranchFilter('');
    setFrameworkFilter('');
    setPrNumberFilter('');
    setFromDateFilter('');
    setToDateFilter('');
    setAppliedFilters({ limit: HISTORY_PAGE_SIZE, offset: 0 });
  };

  const handlePageChange = (nextOffset: number) => {
    setAppliedFilters((prev) => ({
      ...prev,
      limit: HISTORY_PAGE_SIZE,
      offset: Math.max(0, nextOffset),
    }));
  };

  const handleSendPrSummary = async (executionId: string, prNumber: number) => {
    setSendingPrSummaryId(executionId);
    setError(null);
    setNotice(null);
    try {
      const result = await triggerExecutionPrSummary(executionId, prNumber);
      setNotice(`PR #${result.prNumber} test summary recorded (${result.conclusion}).`);
      setPrSummaryExecId(null);
      setPrSummaryNumberInput('');
      if (selectedOrgId) {
        const refreshed = await fetchNotifications(
          selectedOrgId,
          undefined,
          notificationEventFilter || undefined,
        );
        setNotifications(refreshed.notifications);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to send PR test summary.');
    } finally {
      setSendingPrSummaryId(null);
    }
  };

  const handleDownload = async (executionId: string, format: ReportFormat) => {
    const key = `${executionId}:${format}`;
    setDownloadingKey(key);
    setError(null);
    setNotice(null);
    try {
      const { filename, blob } = await downloadExecutionReport(executionId, format);
      triggerBrowserDownload(filename, blob);
      setNotice(`Downloaded ${format.toUpperCase()} report: ${filename}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Unable to download ${format} report.`);
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleGenerateWeekly = async () => {
    if (!selectedOrgId) return;
    setGeneratingWeekly(true);
    setError(null);
    setNotice(null);
    try {
      const result = await generateWeeklyReport(selectedOrgId, true);
      setWeeklyReport(result.report);
      setNotice(
        `Weekly quality report generated (${result.notificationsSent} notification(s) dispatched).`,
      );
      const [refreshed, refreshedWeekly] = await Promise.all([
        fetchNotifications(selectedOrgId, undefined, notificationEventFilter || undefined),
        fetchWeeklyReports(selectedOrgId),
      ]);
      setNotifications(refreshed.notifications);
      setWeeklyReportsHistory(refreshedWeekly.reports);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate weekly quality report.');
    } finally {
      setGeneratingWeekly(false);
    }
  };

  const handleSaveOrgSettings = async () => {
    if (!selectedOrgId || !settings) return;
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateNotificationSettings(selectedOrgId, {
        emailOnFailedTests: settings.emailOnFailedTests,
        emailOnCriticalIssues: settings.emailOnCriticalIssues,
        prSummaries: settings.prSummaries,
        weeklyReport: settings.weeklyReport,
        weeklyReportDay: settings.weeklyReportDay,
      });
      setSettings(updated);
      setNotice('Organization notification settings saved.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save notification settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSavePersonal = async () => {
    if (!selectedOrgId || !settings) return;
    setSavingPersonal(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateMyNotificationSubscription(selectedOrgId, {
        emailOnFailedTests: settings.personalSubscription.emailOnFailedTests,
        emailOnCriticalIssues: settings.personalSubscription.emailOnCriticalIssues,
        weeklyReport: settings.personalSubscription.weeklyReport,
      });
      setSettings(updated);
      setNotice('Personal email preferences updated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save personal preferences.');
    } finally {
      setSavingPersonal(false);
    }
  };

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-reports">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module O</span>
          </div>
          <h2 className="module-page-title">Reports</h2>
          <p className="module-page-description">
            Exportable PDF, JSON, and CSV test reports with PR summaries, weekly quality reports,
            and configurable notifications.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to view reports and notifications</h3>
          <p className="feature-card-body">
            Access downloadable execution reports, weekly quality summaries, searchable execution
            history, and team alert preferences.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-testid="reports-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button type="button" className="btn btn-secondary" onClick={onNavigateRegister}>
              Create account
            </button>
            <button
              type="button"
              className="btn btn-secondary"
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
      data-testid="module-page-reports"
      data-screen-state={
        loading ? 'loading' : error ? 'error' : executions.length === 0 ? 'empty' : 'filled'
      }
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module O</span>
          <span className="status-pill status-pill--ok">Reports &amp; Alerts</span>
        </div>
        <h2 className="module-page-title">Reports</h2>
        <p className="module-page-description">
          Export PDF, JSON, and CSV execution reports, search execution history, review weekly
          quality trends, and manage email notifications and PR test summaries.
        </p>
      </div>

      {notice ? (
        <div className="alert-banner alert-banner--success" data-testid="reports-notice">
          <span>{notice}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          className="alert-banner alert-banner--error"
          role="alert"
          data-testid="reports-error"
        >
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setError(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Organization selector */}
      <div className="panel-card" data-testid="reports-org-card">
        <div className="form-row">
          <label className="field-label" htmlFor="reports-org-select">
            Organization
          </label>
          <select
            id="reports-org-select"
            className="field-select"
            data-testid="reports-org-select"
            value={selectedOrgId}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            disabled={organizations.length === 0}
          >
            {organizations.length === 0 ? (
              <option value="">No organizations found</option>
            ) : (
              organizations.map((org) => (
                <option key={org.orgId} value={org.orgId}>
                  {org.name} ({org.role})
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Section 1: Searchable execution history & PDF/JSON/CSV exports */}
      <section className="panel-card" data-testid="reports-history-section">
        <div className="dashboard-section-header">
          <h3 className="feature-card-title">Searchable Execution History &amp; Exports</h3>
          <span className="status-pill" data-testid="reports-history-count">
            {totalExecutions} execution(s)
          </span>
        </div>

        <form className="form-row" onSubmit={handleSearchSubmit} data-testid="reports-search-form">
          <input
            type="search"
            className="field-input"
            data-testid="reports-search-input"
            placeholder="Search repository, branch, commit SHA, framework, error..."
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
          />
          <select
            className="field-select"
            data-testid="reports-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="timeout">Timeout</option>
            <option value="running">Running</option>
            <option value="queued">Queued</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <input
            type="text"
            className="field-input"
            data-testid="reports-branch-filter"
            placeholder="Branch (e.g. main)"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
          />
          <input
            type="text"
            className="field-input"
            data-testid="reports-framework-filter"
            placeholder="Framework (e.g. pytest)"
            value={frameworkFilter}
            onChange={(e) => setFrameworkFilter(e.target.value)}
          />
          <input
            type="number"
            min={1}
            className="field-input"
            data-testid="reports-pr-filter"
            placeholder="PR #"
            value={prNumberFilter}
            onChange={(e) => setPrNumberFilter(e.target.value)}
          />
          <input
            type="date"
            className="field-input"
            data-testid="reports-from-date-filter"
            aria-label="From date"
            value={fromDateFilter}
            onChange={(e) => setFromDateFilter(e.target.value)}
          />
          <input
            type="date"
            className="field-input"
            data-testid="reports-to-date-filter"
            aria-label="To date"
            value={toDateFilter}
            onChange={(e) => setToDateFilter(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary"
            data-testid="reports-search-button"
          >
            Search
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="reports-reset-filters-button"
            onClick={handleResetFilters}
          >
            Reset
          </button>
        </form>

        {loading ? (
          <p className="feature-card-body">Loading execution history...</p>
        ) : executions.length === 0 ? (
          <p className="feature-card-body" data-testid="reports-history-empty">
            No executions match your current filters.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="reports-history-table">
              <thead>
                <tr>
                  <th>Repository</th>
                  <th>Branch / Commit</th>
                  <th>Framework</th>
                  <th>Status</th>
                  <th>Results</th>
                  <th>Issues</th>
                  <th>Run At</th>
                  <th>Exports</th>
                </tr>
              </thead>
              <tbody>
                {executions.map((item) => (
                  <tr key={item.executionId} data-testid={`history-row-${item.executionId}`}>
                    <td>{item.repositoryFullName}</td>
                    <td>
                      {item.branch}
                      {item.commitSha ? ` (${item.commitSha.slice(0, 7)})` : ''}
                      {item.prNumber ? ` · PR #${item.prNumber}` : ''}
                    </td>
                    <td>{item.framework}</td>
                    <td>
                      <span className={statusPillClass(item.status)}>{item.status}</span>
                    </td>
                    <td>
                      {item.summary.passed}/{item.summary.total} passed ({item.summary.failed}{' '}
                      failed)
                    </td>
                    <td>
                      {item.issuesCount}
                      {item.criticalIssuesCount > 0
                        ? ` (${item.criticalIssuesCount} critical)`
                        : ''}
                    </td>
                    <td>{formatDateTime(item.createdAt)}</td>
                    <td>
                      <div className="button-group">
                        {(['pdf', 'json', 'csv'] as const).map((format) => {
                          const key = `${item.executionId}:${format}`;
                          return (
                            <button
                              key={format}
                              type="button"
                              className="btn btn-secondary"
                              data-testid={`export-${format}-${item.executionId}`}
                              disabled={downloadingKey === key}
                              onClick={() => void handleDownload(item.executionId, format)}
                            >
                              {downloadingKey === key ? '...' : format.toUpperCase()}
                            </button>
                          );
                        })}
                        {item.prNumber ? (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            data-testid={`send-pr-summary-${item.executionId}`}
                            disabled={sendingPrSummaryId === item.executionId}
                            onClick={() =>
                              void handleSendPrSummary(item.executionId, item.prNumber!)
                            }
                          >
                            {sendingPrSummaryId === item.executionId ? '...' : 'PR Summary'}
                          </button>
                        ) : prSummaryExecId === item.executionId ? (
                          <>
                            <input
                              type="number"
                              min={1}
                              className="field-input"
                              data-testid={`pr-summary-number-input-${item.executionId}`}
                              placeholder="PR #"
                              value={prSummaryNumberInput}
                              onChange={(e) => setPrSummaryNumberInput(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              data-testid={`confirm-pr-summary-${item.executionId}`}
                              disabled={
                                sendingPrSummaryId === item.executionId ||
                                !Number.isInteger(Number(prSummaryNumberInput)) ||
                                Number(prSummaryNumberInput) < 1
                              }
                              onClick={() =>
                                void handleSendPrSummary(
                                  item.executionId,
                                  Number(prSummaryNumberInput),
                                )
                              }
                            >
                              Send
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            data-testid={`send-pr-summary-${item.executionId}`}
                            onClick={() => {
                              setPrSummaryExecId(item.executionId);
                              setPrSummaryNumberInput('');
                            }}
                          >
                            PR Summary
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {totalExecutions > HISTORY_PAGE_SIZE ? (
              <div className="button-group" data-testid="reports-history-pagination">
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-testid="reports-history-prev"
                  disabled={(appliedFilters.offset ?? 0) === 0}
                  onClick={() =>
                    handlePageChange((appliedFilters.offset ?? 0) - HISTORY_PAGE_SIZE)
                  }
                >
                  Previous
                </button>
                <span className="status-label">
                  Showing {(appliedFilters.offset ?? 0) + 1}–
                  {Math.min((appliedFilters.offset ?? 0) + executions.length, totalExecutions)} of{' '}
                  {totalExecutions}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-testid="reports-history-next"
                  disabled={(appliedFilters.offset ?? 0) + HISTORY_PAGE_SIZE >= totalExecutions}
                  onClick={() =>
                    handlePageChange((appliedFilters.offset ?? 0) + HISTORY_PAGE_SIZE)
                  }
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Section 2: Weekly Quality Report */}
      <section className="panel-card" data-testid="reports-weekly-section">
        <div className="dashboard-section-header">
          <h3 className="feature-card-title">Weekly Quality Report</h3>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="generate-weekly-report-button"
            disabled={!selectedOrgId || generatingWeekly}
            onClick={() => void handleGenerateWeekly()}
          >
            {generatingWeekly ? 'Generating...' : 'Generate Weekly Report'}
          </button>
        </div>

        {weeklyReport ? (
          <div data-testid="weekly-report-card">
            <p className="feature-card-body" data-testid="weekly-report-period">
              Period: {weeklyReport.periodStart.slice(0, 10)} to{' '}
              {weeklyReport.periodEnd.slice(0, 10)}
            </p>
            <p className="feature-card-body" data-testid="weekly-report-summary">
              {weeklyReport.summaryText}
            </p>
            <div className="kpi-grid" data-testid="weekly-report-metrics">
              <div className="kpi-card">
                <span className="kpi-label">Executions</span>
                <span className="kpi-value">{weeklyReport.metrics.totalExecutions}</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Pass Rate</span>
                <span className="kpi-value">{weeklyReport.metrics.passRatePercent}%</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Failed Tests</span>
                <span className="kpi-value">{weeklyReport.metrics.failedTestCases}</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Open Issues</span>
                <span className="kpi-value">
                  {weeklyReport.metrics.openIssuesCount} ({weeklyReport.metrics.criticalIssuesCount}{' '}
                  critical)
                </span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">PR Summaries</span>
                <span className="kpi-value">{weeklyReport.metrics.prSummariesCount}</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Latest Coverage</span>
                <span className="kpi-value">
                  {weeklyReport.metrics.latestCoveragePercent !== null
                    ? `${weeklyReport.metrics.latestCoveragePercent}%`
                    : 'N/A'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <p className="feature-card-body">No weekly quality report generated yet.</p>
        )}

        {weeklyReportsHistory.length > 0 ? (
          <div className="table-wrap" data-testid="weekly-reports-history">
            <h4 className="feature-card-title">Recent Weekly Snapshots</h4>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Executions</th>
                  <th>Pass Rate</th>
                  <th>Open Issues</th>
                  <th>PR Summaries</th>
                </tr>
              </thead>
              <tbody>
                {weeklyReportsHistory.map((item) => (
                  <tr key={item.reportId}>
                    <td>
                      {item.periodStart.slice(0, 10)} to {item.periodEnd.slice(0, 10)}
                    </td>
                    <td>{item.metrics.totalExecutions}</td>
                    <td>{item.metrics.passRatePercent}%</td>
                    <td>{item.metrics.openIssuesCount}</td>
                    <td>{item.metrics.prSummariesCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* Section 3: Notification settings & audit log */}
      <section className="panel-card" data-testid="reports-notifications-section">
        <div className="dashboard-section-header">
          <h3 className="feature-card-title">Email Notifications &amp; PR Summaries</h3>
          <div className="button-group">
            <select
              className="field-select"
              data-testid="notifications-event-filter"
              aria-label="Filter notifications by event type"
              value={notificationEventFilter}
              onChange={(e) =>
                setNotificationEventFilter(e.target.value as '' | NotificationLogEntry['eventType'])
              }
            >
              <option value="">All events</option>
              <option value="execution_failed">Failed tests</option>
              <option value="critical_issue">Critical issues</option>
              <option value="pr_summary">PR summaries</option>
              <option value="weekly_report">Weekly reports</option>
            </select>
            <span className="status-pill" data-testid="notifications-count">
              {notifications.length} sent
            </span>
          </div>
        </div>

        {settings ? (
          <div className="form-grid" data-testid="notification-settings-form">
            <div>
              <h4 className="feature-card-title">Organization Policy {isAdmin ? '' : '(Admin only)'}</h4>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="setting-email-failed-tests"
                  checked={settings.emailOnFailedTests}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setSettings({ ...settings, emailOnFailedTests: e.target.checked })
                  }
                />
                <span>Email on failed test executions</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="setting-email-critical-issues"
                  checked={settings.emailOnCriticalIssues}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setSettings({ ...settings, emailOnCriticalIssues: e.target.checked })
                  }
                />
                <span>Email on critical issues</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="setting-pr-summaries"
                  checked={settings.prSummaries}
                  disabled={!isAdmin}
                  onChange={(e) => setSettings({ ...settings, prSummaries: e.target.checked })}
                />
                <span>Post PR test summaries</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="setting-weekly-report"
                  checked={settings.weeklyReport}
                  disabled={!isAdmin}
                  onChange={(e) => setSettings({ ...settings, weeklyReport: e.target.checked })}
                />
                <span>Generate weekly quality report</span>
              </label>
              <div className="form-row">
                <label className="field-label" htmlFor="setting-weekly-report-day">
                  Weekly report day
                </label>
                <select
                  id="setting-weekly-report-day"
                  className="field-select"
                  data-testid="setting-weekly-report-day"
                  value={settings.weeklyReportDay}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setSettings({ ...settings, weeklyReportDay: Number(e.target.value) })
                  }
                >
                  {WEEKDAY_LABELS.map((label, dayIdx) => (
                    <option key={label} value={dayIdx}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              {isAdmin ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="save-notification-settings-button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveOrgSettings()}
                >
                  {savingSettings ? 'Saving...' : 'Save Organization Settings'}
                </button>
              ) : null}
            </div>

            <div>
              <h4 className="feature-card-title">My Subscription</h4>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="personal-email-failed-tests"
                  checked={settings.personalSubscription.emailOnFailedTests}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      personalSubscription: {
                        ...settings.personalSubscription,
                        emailOnFailedTests: e.target.checked,
                      },
                    })
                  }
                />
                <span>Receive failed execution emails</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="personal-email-critical-issues"
                  checked={settings.personalSubscription.emailOnCriticalIssues}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      personalSubscription: {
                        ...settings.personalSubscription,
                        emailOnCriticalIssues: e.target.checked,
                      },
                    })
                  }
                />
                <span>Receive critical issue emails</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  data-testid="personal-weekly-report"
                  checked={settings.personalSubscription.weeklyReport}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      personalSubscription: {
                        ...settings.personalSubscription,
                        weeklyReport: e.target.checked,
                      },
                    })
                  }
                />
                <span>Receive weekly quality report</span>
              </label>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="save-personal-subscription-button"
                disabled={savingPersonal}
                onClick={() => void handleSavePersonal()}
              >
                {savingPersonal ? 'Saving...' : 'Save My Preferences'}
              </button>
            </div>
          </div>
        ) : null}

        <div className="table-wrap">
          {notifications.length === 0 ? (
            <p className="feature-card-body" data-testid="notifications-empty">
              No notifications recorded yet.
            </p>
          ) : (
            <table className="data-table" data-testid="notifications-log-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Channel</th>
                  <th>Recipient</th>
                  <th>Subject</th>
                  <th>Delivery</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {notifications.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.eventType}</td>
                    <td>{entry.channel}</td>
                    <td>{entry.recipientEmail ?? 'PR Thread'}</td>
                    <td>{entry.subject}</td>
                    <td>
                      <span className={statusPillClass(entry.deliveryState)}>
                        {entry.deliveryState}
                      </span>
                    </td>
                    <td>{formatDateTime(entry.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </section>
  );
}
