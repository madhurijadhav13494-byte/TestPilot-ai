import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  listE2ERuns,
  runE2ETests,
  type BrowserEngine,
  type E2ERunResponse,
  type ViewportPreset,
} from './e2eApi';

export interface E2ETestingPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

const ALL_BROWSERS: BrowserEngine[] = ['chromium', 'firefox', 'webkit'];
const ALL_VIEWPORTS: ViewportPreset[] = ['desktop', 'tablet', 'mobile'];

export function E2ETestingPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: E2ETestingPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [runs, setRuns] = useState<E2ERunResponse[]>([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [routesInput, setRoutesInput] = useState('/, /login, /dashboard');
  const [storiesInput, setStoriesInput] = useState('');
  const [acceptanceCriteriaInput, setAcceptanceCriteriaInput] = useState('');
  const [behaviorsInput, setBehaviorsInput] = useState('');
  const [browsers, setBrowsers] = useState<BrowserEngine[]>(['chromium', 'firefox', 'webkit']);
  const [viewports, setViewports] = useState<ViewportPreset[]>(['desktop', 'tablet', 'mobile']);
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
      const items = await listE2ERuns(repoId, signal);
      setRuns(items);
      setSelectedRunId((prev) =>
        prev && items.some((r) => r.runId === prev) ? prev : (items[0]?.runId ?? ''),
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to load E2E runs.');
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

  const toggleBrowser = (engine: BrowserEngine) => {
    setBrowsers((prev) =>
      prev.includes(engine)
        ? prev.length > 1
          ? prev.filter((b) => b !== engine)
          : prev
        : [...prev, engine],
    );
  };

  const toggleViewport = (preset: ViewportPreset) => {
    setViewports((prev) =>
      prev.includes(preset)
        ? prev.length > 1
          ? prev.filter((v) => v !== preset)
          : prev
        : [...prev, preset],
    );
  };

  const handleRunE2E = async () => {
    if (!selectedRepoId) {
      setError('Select a repository before running E2E browser tests.');
      return;
    }
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const routes = routesInput
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);
      const userStories = storiesInput
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const acceptanceCriteria = acceptanceCriteriaInput
        .split('\n')
        .map((c) => c.trim())
        .filter(Boolean);
      const behaviors = behaviorsInput
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [namePart, routePart, outcomePart] = line.split('|').map((s) => s.trim());
          return {
            name: namePart || line,
            route: routePart || '/',
            outcome: outcomePart || namePart || line,
          };
        });
      const created = await runE2ETests(selectedRepoId, {
        routes,
        userStories,
        acceptanceCriteria,
        behaviors,
        browsers,
        viewports,
      });
      setRuns((prev) => [created, ...prev]);
      setSelectedRunId(created.runId);
      setNotice(
        `E2E run completed: ${created.summary.passed}/${created.summary.executionsTotal} passed across ${created.browsers.length} browser(s).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start E2E run.');
    } finally {
      setRunning(false);
    }
  };

  const selectedRun = runs.find((r) => r.runId === selectedRunId) ?? runs[0] ?? null;

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-e2e-testing">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module I</span>
            <span className="status-pill status-pill--loading">Authentication Required</span>
          </div>
          <h2 className="module-page-title">E2E Testing</h2>
          <p className="module-page-description">
            Generate and run cross-browser Playwright scenarios with screenshot, console error,
            failed request, trace, and responsive viewport artifacts.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to run E2E tests</h3>
          <p className="feature-card-body">
            Sign in to generate browser user journeys and inspect cross-browser failure artifacts.
          </p>
          <div className="org-action-row">
            <button
              type="button"
              className="auth-submit-button"
              data-testid="e2e-signin-cta"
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
      data-testid="module-page-e2e-testing"
      data-screen-state={loading ? 'loading' : error ? 'error' : runs.length === 0 ? 'empty' : 'filled'}
      aria-labelledby="e2e-page-heading"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module I</span>
          <span className="status-pill status-pill--ok">Playwright Ready</span>
        </div>
        <h2 id="e2e-page-heading" className="module-page-title">
          E2E Testing
        </h2>
        <p className="module-page-description">
          Generate AI browser scenarios from routes and user stories, execute across browsers and
          viewports, and inspect screenshots, traces, console errors, and failed requests.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="e2e-notice">
          <span>{notice}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="e2e-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="status-card" data-testid="e2e-controls-card">
        <h3 className="feature-card-title">Run E2E browser suite</h3>
        <div className="status-grid">
          <label className="auth-field">
            <span className="auth-label">Organization</span>
            <select
              className="auth-input"
              data-testid="e2e-org-select"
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
              data-testid="e2e-repo-select"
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
        </div>

        <div className="status-grid">
          <label className="auth-field">
            <span className="auth-label">Routes (comma-separated)</span>
            <input
              type="text"
              className="auth-input"
              data-testid="e2e-routes-input"
              value={routesInput}
              onChange={(e) => setRoutesInput(e.target.value)}
              placeholder="/, /login, /dashboard"
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">User stories (optional, one per line)</span>
            <textarea
              className="auth-input"
              data-testid="e2e-stories-input"
              rows={2}
              value={storiesInput}
              onChange={(e) => setStoriesInput(e.target.value)}
              placeholder="As a user, I can sign in and open /dashboard"
            />
          </label>
        </div>

        <div className="status-grid">
          <label className="auth-field">
            <span className="auth-label">Acceptance criteria (optional, one per line)</span>
            <textarea
              className="auth-input"
              data-testid="e2e-acceptance-criteria-input"
              rows={2}
              value={acceptanceCriteriaInput}
              onChange={(e) => setAcceptanceCriteriaInput(e.target.value)}
              placeholder="Submitting the form shows a confirmation message"
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">
              Existing behavior (optional, one per line: Name | /route | Expected outcome)
            </span>
            <textarea
              className="auth-input"
              data-testid="e2e-behaviors-input"
              rows={2}
              value={behaviorsInput}
              onChange={(e) => setBehaviorsInput(e.target.value)}
              placeholder="Logout redirect | /logout | Redirects to /login"
            />
          </label>
        </div>

        <div className="org-action-row">
          <div role="group" aria-label="Browsers" data-testid="e2e-browsers-group">
            {ALL_BROWSERS.map((engine) => (
              <label key={engine} style={{ marginRight: '0.75rem' }}>
                <input
                  type="checkbox"
                  checked={browsers.includes(engine)}
                  onChange={() => toggleBrowser(engine)}
                />{' '}
                {engine}
              </label>
            ))}
          </div>
          <div role="group" aria-label="Viewports" data-testid="e2e-viewports-group">
            {ALL_VIEWPORTS.map((vp) => (
              <label key={vp} style={{ marginRight: '0.75rem' }}>
                <input
                  type="checkbox"
                  checked={viewports.includes(vp)}
                  onChange={() => toggleViewport(vp)}
                />{' '}
                {vp}
              </label>
            ))}
          </div>
          <button
            type="button"
            className="auth-submit-button"
            data-testid="run-e2e-tests-button"
            disabled={running || !selectedRepoId}
            onClick={() => void handleRunE2E()}
          >
            {running ? 'Running E2E Suite...' : 'Run E2E Tests'}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="feature-card-body">Loading E2E test runs...</p>
      ) : !selectedRun ? (
        <div className="module-empty-state" data-testid="e2e-empty-state">
          <h3 className="feature-card-title">No E2E runs yet</h3>
          <p className="feature-card-body">
            Trigger an E2E browser run above to generate Playwright scenarios and capture artifacts.
          </p>
        </div>
      ) : (
        <div className="status-card" data-testid="e2e-report-card">
          <div className="status-card-header">
            <h3 className="feature-card-title">E2E Run Results</h3>
            <span
              className={
                selectedRun.summary.failed > 0
                  ? 'status-pill status-pill--error'
                  : 'status-pill status-pill--ok'
              }
              data-testid="e2e-run-status"
            >
              {selectedRun.summary.passRatePercent}% passed ({selectedRun.summary.passed}/
              {selectedRun.summary.executionsTotal})
            </span>
          </div>

          <div className="status-grid" data-testid="e2e-browser-matrix">
            <article className="status-card">
              <h4 className="feature-card-title">Cross-browser matrix</h4>
              <dl className="status-meta">
                {selectedRun.artifacts.browserMatrix.map((entry) => (
                  <div className="status-meta-row" key={entry.browser}>
                    <dt>{entry.browser}</dt>
                    <dd>
                      {entry.passed}/{entry.total} passed ({entry.durationMs} ms) ·{' '}
                      {entry.status ?? (entry.failed > 0 ? 'failed' : 'passed')}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
            <article className="status-card" data-testid="e2e-responsive-matrix">
              <h4 className="feature-card-title">Responsive viewports</h4>
              <dl className="status-meta">
                {selectedRun.artifacts.responsiveMatrix.map((entry) => (
                  <div className="status-meta-row" key={entry.viewport}>
                    <dt>
                      {entry.viewport} ({entry.width}x{entry.height})
                    </dt>
                    <dd>
                      {entry.passed}/{entry.total} passed ·{' '}
                      {entry.layoutValidated === false ? 'unchecked' : 'layout validated'}
                      {entry.horizontalOverflow ? ' · overflow detected' : ''}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          </div>

          <div data-testid="e2e-category-coverage">
            <h4 className="feature-card-title">Scenario category coverage</h4>
            <div className="hero-badge-row">
              {(selectedRun.summary.coveredCategories ?? []).map((cat) => (
                <span key={cat} className="status-pill status-pill--ok">
                  {cat}
                </span>
              ))}
              {(selectedRun.summary.missingCategories ?? []).map((cat) => (
                <span key={cat} className="status-pill status-pill--loading">
                  missing: {cat}
                </span>
              ))}
            </div>
          </div>

          <div data-testid="e2e-scenarios-list">
            <h4 className="feature-card-title">Generated scenarios ({selectedRun.scenarios.length})</h4>
            <ul>
              {selectedRun.scenarios.map((sc) => (
                <li key={sc.id}>
                  <strong>{sc.title}</strong> — {sc.category} ({sc.route}) · {sc.steps.length} step(s)
                  <details>
                    <summary>View Playwright code</summary>
                    <pre>{sc.playwrightCode}</pre>
                  </details>
                </li>
              ))}
            </ul>
          </div>

          <div data-testid="e2e-artifacts-panel">
            <h4 className="feature-card-title">Captured artifacts</h4>
            <dl className="status-meta">
              <div className="status-meta-row">
                <dt>Screenshots</dt>
                <dd>{selectedRun.summary.screenshotCount}</dd>
              </div>
              <div className="status-meta-row">
                <dt>Failure screenshots</dt>
                <dd>{selectedRun.summary.failureScreenshotCount ?? 0}</dd>
              </div>
              <div className="status-meta-row">
                <dt>Traces</dt>
                <dd>{selectedRun.summary.traceCount}</dd>
              </div>
              <div className="status-meta-row">
                <dt>Failure traces</dt>
                <dd>{selectedRun.summary.failureTraceCount ?? 0}</dd>
              </div>
              <div className="status-meta-row">
                <dt>Console errors</dt>
                <dd>{selectedRun.summary.consoleErrorCount}</dd>
              </div>
              <div className="status-meta-row">
                <dt>Failed requests</dt>
                <dd>{selectedRun.summary.failedRequestCount}</dd>
              </div>
            </dl>

            {(selectedRun.artifacts.failureScreenshots?.length > 0 ||
              selectedRun.artifacts.failureTraces?.length > 0) && (
              <div data-testid="e2e-failure-artifacts">
                <h5 className="feature-card-title">Failure screenshots &amp; traces</h5>
                <ul>
                  {(selectedRun.artifacts.failureScreenshots ?? []).map((shot) => (
                    <li key={shot.id}>
                      [{shot.browser}/{shot.viewport}] {shot.label}: <code>{shot.storageKey}</code>
                    </li>
                  ))}
                  {(selectedRun.artifacts.failureTraces ?? []).map((trace) => (
                    <li key={trace.storageKey}>
                      [{trace.browser}/{trace.viewport}] trace ({trace.durationMs} ms):{' '}
                      <code>{trace.storageKey}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {selectedRun.artifacts.consoleErrors.length > 0 && (
              <div data-testid="e2e-console-errors-list">
                <h5 className="feature-card-title">Console errors</h5>
                <ul>
                  {selectedRun.artifacts.consoleErrors.map((err, idx) => (
                    <li key={`${err.scenarioId}-${idx}`}>
                      [{err.browser}/{err.viewport}] {err.message}
                      {err.sourceUrl ? ` (${err.sourceUrl})` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {selectedRun.artifacts.failedRequests.length > 0 && (
              <div data-testid="e2e-failed-requests-list">
                <h5 className="feature-card-title">Failed network requests</h5>
                <ul>
                  {selectedRun.artifacts.failedRequests.map((req, idx) => (
                    <li key={`${req.scenarioId}-${idx}`}>
                      [{req.browser}/{req.viewport}] {req.method} {req.url} → HTTP {req.statusCode}{' '}
                      ({req.failureText})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
