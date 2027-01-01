import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  discoverApiEndpoints,
  getApiTestingCapabilities,
  listApiTestRuns,
  runApiTests,
  type ApiProtocol,
  type ApiTestRunResponse,
  type ApiTestingCapabilitiesResponse,
  type DiscoverEndpointsResponse,
} from './apiTestsApi';

export interface ApiTestsPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function statusPillClass(passed: boolean): string {
  return passed ? 'status-pill status-pill--ok' : 'status-pill status-pill--error';
}

export function ApiTestsPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: ApiTestsPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [runs, setRuns] = useState<ApiTestRunResponse[]>([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [openApiSpec, setOpenApiSpec] = useState('');
  const [slaThresholdMs, setSlaThresholdMs] = useState('500');
  const [protocol, setProtocol] = useState<ApiProtocol>('rest');
  const [capabilities, setCapabilities] = useState<ApiTestingCapabilitiesResponse | null>(null);
  const [discoveredPreview, setDiscoveredPreview] = useState<DiscoverEndpointsResponse | null>(null);
  const [discovering, setDiscovering] = useState(false);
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
      setSelectedRunId('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadOrgs(controller.signal);
    void getApiTestingCapabilities(controller.signal)
      .then((caps) => setCapabilities(caps))
      .catch(() => {
        // Fallback static roadmap copy is rendered if capabilities endpoint is unavailable.
      });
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
          setRuns([]);
          setSelectedRunId('');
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

  const loadRuns = useCallback(async (repoId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const items = await listApiTestRuns(repoId, signal);
      setRuns(items);
      setSelectedRunId((prev) =>
        prev && items.some((r) => r.runId === prev) ? prev : (items[0]?.runId ?? ''),
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to load API test runs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser || !selectedRepoId) return;
    const controller = new AbortController();
    void loadRuns(selectedRepoId, controller.signal);
    return () => controller.abort();
  }, [currentUser, selectedRepoId, loadRuns]);

  const handleDiscoverEndpoints = async () => {
    if (!selectedRepoId) return;
    setDiscovering(true);
    setError(null);
    setNotice(null);
    try {
      const preview = await discoverApiEndpoints(selectedRepoId, {
        protocol,
        openApiSpec: openApiSpec.trim().length > 0 ? openApiSpec.trim() : undefined,
      });
      setDiscoveredPreview(preview);
      setNotice(
        `Discovered ${preview.total} REST endpoint(s) from ${preview.sourceType}${preview.title ? ` (${preview.title})` : ''}.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to discover API endpoints.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleRunApiTests = async () => {
    if (!selectedRepoId) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const parsedSla = Number(slaThresholdMs);
      const created = await runApiTests(selectedRepoId, {
        protocol,
        openApiSpec: openApiSpec.trim().length > 0 ? openApiSpec.trim() : undefined,
        slaThresholdMs: Number.isFinite(parsedSla) && parsedSla > 0 ? Math.round(parsedSla) : 500,
        includeAuthTests: true,
        includeInvalidInputTests: true,
      });
      setRuns((prev) => [created, ...prev.filter((r) => r.runId !== created.runId)]);
      setSelectedRunId(created.runId);
      setNotice(
        `Completed API test run ${created.runId.slice(0, 8)} (${created.summary.endpointsTotal} endpoints, ${created.summary.passRatePercent}% pass rate).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run API tests.');
    } finally {
      setRunning(false);
    }
  };

  const graphqlMessage =
    capabilities?.protocols.graphql.message ??
    'GraphQL API testing is marked as a future enhancement and is not implemented.';
  const isGraphQlSelected = protocol === 'graphql';

  const selectedRun = runs.find((r) => r.runId === selectedRunId) ?? null;

  return (
    <section
      className="module-page"
      data-testid="module-page-api-testing"
      data-screen-state={loading ? 'loading' : error ? 'error' : runs.length === 0 ? 'empty' : 'filled'}
      aria-labelledby="module-heading-api-testing"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module H</span>
          {selectedRun && (
            <span
              className={statusPillClass(selectedRun.summary.checksFailed === 0)}
              data-testid="selected-api-run-status"
            >
              {selectedRun.summary.passRatePercent}% pass rate
            </span>
          )}
        </div>
        <h2 id="module-heading-api-testing" className="module-page-title">
          API Testing
        </h2>
        <p className="module-page-description">
          Discover REST endpoints or import an OpenAPI specification, validate schemas, auth,
          headers, parameters, and error contracts, and review response-time reports.
        </p>
      </div>

      {!currentUser ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to run API tests</h3>
          <p className="feature-card-body">
            API test discovery, contract validations, and reports are scoped per organization.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="api-tests-signin-cta"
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
              data-testid="api-tests-notice"
            >
              <span>{notice}</span>
              <button type="button" className="refresh-button" onClick={() => setNotice(null)}>
                Dismiss
              </button>
            </div>
          )}
          {error && (
            <div
              className="auth-alert auth-alert--error"
              role="alert"
              data-testid="api-tests-error"
            >
              <span>{error}</span>
              <button
                type="button"
                className="refresh-button"
                onClick={() => {
                  setError(null);
                  if (selectedRepoId) void loadRuns(selectedRepoId);
                }}
              >
                Retry
              </button>
            </div>
          )}

          <article className="status-card" data-testid="api-tests-roadmap-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Protocol support &amp; roadmap</h3>
              <div className="hero-badge-row">
                <span className="status-pill status-pill--ok" data-testid="rest-support-badge">
                  REST: Implemented
                </span>
                <span className="status-pill" data-testid="graphql-roadmap-badge">
                  GraphQL: Future enhancement (not implemented)
                </span>
              </div>
            </div>
            <p className="feature-card-body">
              REST API endpoint discovery, OpenAPI specification import, and all eight validation
              categories (methods, parameters, headers, statuses, schemas, authentication, invalid
              inputs, and error responses) are active with response-time reporting.{' '}
              {graphqlMessage}
            </p>
          </article>

          <article className="status-card" data-testid="api-tests-controls-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Run API contract suite</h3>
              <button
                type="button"
                className="refresh-button"
                data-testid="api-tests-refresh-button"
                disabled={loading || !selectedRepoId}
                onClick={() => {
                  if (selectedRepoId) void loadRuns(selectedRepoId);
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
                data-testid="api-tests-org-select"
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
                data-testid="api-tests-repo-select"
                onChange={(event) => setSelectedRepoId(event.target.value)}
              >
                {repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.fullName}
                  </option>
                ))}
              </select>
              <select
                className="auth-input role-select"
                aria-label="Select API protocol"
                value={protocol}
                data-testid="api-tests-protocol-select"
                onChange={(event) => setProtocol(event.target.value as ApiProtocol)}
              >
                <option value="rest">REST (Implemented)</option>
                <option value="graphql">GraphQL (Future enhancement)</option>
              </select>
              <input
                type="number"
                className="auth-input"
                placeholder="SLA threshold (ms)"
                aria-label="SLA threshold in milliseconds"
                value={slaThresholdMs}
                data-testid="api-tests-sla-input"
                onChange={(event) => setSlaThresholdMs(event.target.value)}
              />
              <button
                type="button"
                className="refresh-button"
                disabled={discovering || !selectedRepoId || isGraphQlSelected}
                data-testid="discover-endpoints-button"
                onClick={() => void handleDiscoverEndpoints()}
              >
                {discovering ? 'Discovering...' : 'Preview Endpoints'}
              </button>
              <button
                type="button"
                className="cta-button cta-button--primary"
                disabled={running || !selectedRepoId || isGraphQlSelected}
                data-testid="run-api-tests-button"
                onClick={() => void handleRunApiTests()}
              >
                {running ? 'Running...' : 'Run API Tests'}
              </button>
            </div>
            {isGraphQlSelected && (
              <div
                className="auth-alert"
                role="status"
                style={{ marginTop: '0.75rem' }}
                data-testid="graphql-future-notice"
              >
                <span>{graphqlMessage}</span>
              </div>
            )}
            <div style={{ marginTop: '0.75rem' }}>
              <textarea
                className="auth-input"
                rows={4}
                placeholder="Optional OpenAPI 3.x JSON spec (leave blank to validate analyzed repository endpoints)"
                aria-label="OpenAPI JSON specification"
                value={openApiSpec}
                data-testid="api-tests-openapi-input"
                onChange={(event) => setOpenApiSpec(event.target.value)}
              />
            </div>
          </article>

          {discoveredPreview && (
            <article className="status-card" data-testid="api-tests-discovered-card">
              <div className="status-card-header">
                <h3 className="feature-card-title">
                  Discovered endpoints ({discoveredPreview.total})
                </h3>
                <span className="status-pill status-pill--ok">
                  source: {discoveredPreview.sourceType}
                </span>
              </div>
              {discoveredPreview.baseUrl && (
                <p className="feature-card-body">
                  Base URL: <code>{discoveredPreview.baseUrl}</code>
                  {discoveredPreview.securitySchemes.length > 0 && (
                    <> · Auth schemes: {discoveredPreview.securitySchemes.join(', ')}</>
                  )}
                </p>
              )}
              {discoveredPreview.endpoints.length === 0 ? (
                <p className="feature-card-body">
                  No endpoints discovered yet. Paste an OpenAPI JSON specification or run code
                  analysis on the repository first.
                </p>
              ) : (
                <ul className="org-list" data-testid="api-tests-discovered-list">
                  {discoveredPreview.endpoints.map((ep) => (
                    <li key={`${ep.method}-${ep.path}`} className="org-list-row">
                      <span>
                        <code>
                          {ep.method} {ep.path}
                        </code>
                        {ep.summary ? ` — ${ep.summary}` : ''}
                      </span>
                      <span className="status-pill">
                        {ep.requiresAuth ? 'auth required' : 'public'} · {ep.source ?? 'rest'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          )}

          {loading ? (
            <div className="module-empty-state" data-testid="api-tests-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                Loading API test runs...
              </div>
            </div>
          ) : runs.length === 0 ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No API test runs yet</h3>
              <p className="feature-card-body">
                Select a repository and click Run API Tests to discover endpoints and generate a
                validation and response-time report.
              </p>
            </div>
          ) : (
            <div className="status-grid" data-testid="api-tests-content-grid">
              <article className="status-card" data-testid="api-tests-runs-card">
                <h3 className="feature-card-title">API test runs ({runs.length})</h3>
                <ul className="org-list" data-testid="api-tests-runs-list">
                  {runs.map((run) => (
                    <li key={run.runId} className="org-list-row">
                      <button
                        type="button"
                        className="refresh-button"
                        data-testid={`api-test-run-item-${run.runId}`}
                        aria-pressed={run.runId === selectedRunId}
                        onClick={() => setSelectedRunId(run.runId)}
                      >
                        <strong>{run.sourceType}</strong> · {run.summary.endpointsTotal} endpoints ·{' '}
                        {run.summary.checksPassed}/{run.summary.checksTotal} checks
                      </button>
                      <span className={statusPillClass(run.summary.checksFailed === 0)}>
                        {run.summary.passRatePercent}%
                      </span>
                    </li>
                  ))}
                </ul>
              </article>

              {selectedRun && (
                <article className="status-card" data-testid="api-tests-report-card">
                  <div className="status-card-header">
                    <h3 className="feature-card-title">
                      API Test Report ({selectedRun.runId.slice(0, 8)})
                    </h3>
                    <span className={statusPillClass(selectedRun.summary.checksFailed === 0)}>
                      {selectedRun.summary.endpointsPassed}/{selectedRun.summary.endpointsTotal}{' '}
                      passed
                    </span>
                  </div>

                  <dl className="status-meta" data-testid="api-tests-metrics">
                    <div className="status-meta-row">
                      <dt>Pass rate</dt>
                      <dd>{selectedRun.report.passRatePercent}%</dd>
                    </div>
                    <div className="status-meta-row">
                      <dt>Latency (avg / p95 / max)</dt>
                      <dd>
                        {selectedRun.report.responseTime.avgMs} ms /{' '}
                        {selectedRun.report.responseTime.p95Ms} ms /{' '}
                        {selectedRun.report.responseTime.maxMs} ms
                      </dd>
                    </div>
                    <div className="status-meta-row">
                      <dt>SLA breaches</dt>
                      <dd>
                        {selectedRun.report.responseTime.slaBreaches} (limit{' '}
                        {selectedRun.report.responseTime.slaThresholdMs} ms)
                      </dd>
                    </div>
                    {selectedRun.report.responseTime.slowestEndpoint && (
                      <div className="status-meta-row">
                        <dt>Slowest endpoint</dt>
                        <dd>
                          <code>{selectedRun.report.responseTime.slowestEndpoint}</code>
                        </dd>
                      </div>
                    )}
                  </dl>

                  <h4 className="feature-card-title">Validation breakdown</h4>
                  <ul className="org-list" data-testid="api-tests-category-breakdown">
                    {selectedRun.report.categoryBreakdown.map((item) => (
                      <li key={item.category} className="org-list-row">
                        <span>
                          <code>{item.category}</code> — {item.passed}/{item.total} passed
                        </span>
                        <span className={statusPillClass(item.failed === 0)}>
                          {item.failed === 0 ? 'ok' : `${item.failed} failed`}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <h4 className="feature-card-title">Endpoint results</h4>
                  {selectedRun.results.length === 0 ? (
                    <p className="feature-card-body">
                      No endpoints discovered for this run. Paste an OpenAPI JSON spec or analyze
                      the repository first.
                    </p>
                  ) : (
                    <ul className="org-list" data-testid="api-tests-results-list">
                      {selectedRun.results.map((res) => (
                        <li
                          key={`${res.method}-${res.path}`}
                          className="org-list-row"
                          style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.5rem' }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '0.5rem',
                            }}
                          >
                            <div>
                              <code>
                                {res.method} {res.path}
                              </code>{' '}
                              · HTTP {res.actualStatus} · {res.durationMs} ms ({res.passedCount}/
                              {res.checks.length} checks)
                            </div>
                            <span className={statusPillClass(res.status === 'passed')}>
                              {res.status}
                            </span>
                          </div>
                          {res.checks.length > 0 && (
                            <details>
                              <summary
                                style={{
                                  cursor: 'pointer',
                                  fontSize: 'var(--font-size-sm-tight)',
                                }}
                              >
                                View {res.checks.length} validation check(s)
                              </summary>
                              <ul
                                className="org-list"
                                style={{ marginTop: '0.5rem' }}
                                data-testid={`api-tests-endpoint-checks-${res.method}-${res.path}`}
                              >
                                {res.checks.map((chk) => (
                                  <li key={`${chk.category}-${chk.name}`} className="org-list-row">
                                    <span>
                                      <code>{chk.category}</code> — {chk.name}: {chk.message}
                                    </span>
                                    <span className={statusPillClass(chk.passed)}>
                                      {chk.passed ? 'pass' : 'fail'}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </li>
                      ))}
                    </ul>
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
