import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  listImpactAnalyses,
  listRepositoryAnalyses,
  runImpactAnalysis,
  runRepositoryAnalysis,
  type ImpactAnalysisResponse,
  type RepositoryAnalysisResponse,
} from './analysisApi';

export interface AnalysisPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
  onOpenGraph: () => void;
}

export function AnalysisPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
  onOpenGraph,
}: AnalysisPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [branch, setBranch] = useState('main');
  const [analyses, setAnalyses] = useState<RepositoryAnalysisResponse[]>([]);
  const [impactAnalyses, setImpactAnalyses] = useState<ImpactAnalysisResponse[]>([]);
  const [changedFilesInput, setChangedFilesInput] = useState('');
  const [runningImpact, setRunningImpact] = useState(false);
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
      setAnalyses([]);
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
          setAnalyses([]);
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
    void Promise.all([
      listRepositoryAnalyses(selectedRepoId, controller.signal),
      listImpactAnalyses(selectedRepoId, controller.signal).catch(() => []),
    ])
      .then(([items, impacts]) => {
        setAnalyses(items);
        if (Array.isArray(impacts)) {
          setImpactAnalyses(impacts);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load analyses.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const handleRunAnalysis = async () => {
    if (!selectedRepoId) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await runRepositoryAnalysis(selectedRepoId, {
        branch: branch.trim() || 'main',
      });
      setAnalyses((prev) => [result, ...prev.filter((a) => a.id !== result.id)]);
      setNotice(
        `Analysis completed: ${result.summary.filesAnalyzed} file(s), ${result.summary.nodesCount} graph node(s), ${result.summary.edgesCount} edge(s).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run code analysis.');
    } finally {
      setRunning(false);
    }
  };

  const handleRunImpactAnalysis = async () => {
    if (!selectedRepoId) return;
    setRunningImpact(true);
    setError(null);
    setNotice(null);
    try {
      const changedFiles = changedFilesInput
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      const result = await runImpactAnalysis(selectedRepoId, {
        ...(changedFiles.length > 0 ? { changedFiles } : {}),
        headRef: branch.trim() || 'main',
      });
      setImpactAnalyses((prev) => [result, ...prev.filter((item) => item.id !== result.id)]);
      setNotice(
        `Impact analysis completed: ${result.summary.impactedFilesCount} impacted file(s), risk ${result.riskLevel} (${result.riskScore}/100), scope ${result.recommendedScope}.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run impact analysis.');
    } finally {
      setRunningImpact(false);
    }
  };

  const latest = analyses[0] ?? null;
  const latestImpact = impactAnalyses[0] ?? null;

  return (
    <section
      className="module-page"
      data-testid="module-page-analysis"
      aria-labelledby="module-heading-analysis"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module C</span>
          {latest && <span className="status-pill status-pill--ok">{latest.status}</span>}
        </div>
        <h2 id="module-heading-analysis" className="module-page-title">
          Code Analysis
        </h2>
        <p className="module-page-description">
          Detect languages and frameworks, parse functions, classes, imports, endpoints, database
          models, complexity metrics, and search the persisted knowledge graph.
        </p>
      </div>

      {!currentUser ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to analyze repositories</h3>
          <p className="feature-card-body">
            Static code analysis and knowledge graph indexing are isolated per organization.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="analysis-signin-cta"
              onClick={onNavigateLogin}
            >
              Sign in
            </button>
            <button
              type="button"
              className="cta-button"
              onClick={onNavigateRegister}
            >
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
            <div className="auth-alert auth-alert--success" role="status" data-testid="analysis-notice">
              <span>{notice}</span>
            </div>
          )}
          {error && (
            <div className="auth-alert auth-alert--error" role="alert" data-testid="analysis-error">
              <span>{error}</span>
            </div>
          )}

          <article className="status-card" data-testid="analysis-controls-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Run repository analysis</h3>
              <button
                type="button"
                className="refresh-button"
                data-testid="open-knowledge-graph-button"
                onClick={onOpenGraph}
              >
                Search Knowledge Graph
              </button>
            </div>
            <div className="invite-form-grid">
              <select
                className="auth-input role-select"
                aria-label="Select organization"
                value={selectedOrgId}
                data-testid="analysis-org-select"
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
                data-testid="analysis-repo-select"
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
                aria-label="Analysis branch"
                value={branch}
                data-testid="analysis-branch-input"
                onChange={(event) => setBranch(event.target.value)}
              />
              <button
                type="button"
                className="cta-button cta-button--primary"
                disabled={running || !selectedRepoId}
                data-testid="run-analysis-button"
                onClick={() => void handleRunAnalysis()}
              >
                {running ? 'Analyzing...' : 'Run Analysis'}
              </button>
            </div>
          </article>

          {loading ? (
            <div className="module-empty-state" data-testid="analysis-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                Loading analysis results...
              </div>
            </div>
          ) : !latest ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No analysis runs yet</h3>
              <p className="feature-card-body">
                Select a repository and click Run Analysis to index languages, frameworks, AST
                symbols, endpoints, models, dependencies, and complexity metrics.
              </p>
            </div>
          ) : (
            <div className="status-grid" data-testid="analysis-results-grid">
              <article className="status-card" data-testid="analysis-languages-card">
                <h3 className="feature-card-title">Languages &amp; Frameworks</h3>
                <div className="hero-badge-row">
                  {latest.languages.map((lang) => (
                    <span key={lang.name} className="badge">
                      {lang.name} ({lang.percentage}%)
                    </span>
                  ))}
                </div>
                <div className="hero-badge-row">
                  {latest.frameworks.map((fw) => (
                    <span key={fw.name} className="module-planned-item">
                      {fw.name} · {fw.category}
                    </span>
                  ))}
                </div>
              </article>

              <article className="status-card" data-testid="analysis-complexity-card">
                <h3 className="feature-card-title">Complexity Metrics</h3>
                <dl className="status-meta">
                  <div className="status-meta-row">
                    <dt>Files analyzed</dt>
                    <dd>{latest.summary.filesAnalyzed}</dd>
                  </div>
                  <div className="status-meta-row">
                    <dt>Avg cyclomatic</dt>
                    <dd>{latest.complexity.averageCyclomaticComplexity}</dd>
                  </div>
                  <div className="status-meta-row">
                    <dt>Avg maintainability</dt>
                    <dd>{latest.complexity.averageMaintainabilityIndex}</dd>
                  </div>
                  <div className="status-meta-row">
                    <dt>Knowledge graph</dt>
                    <dd>
                      {latest.summary.nodesCount} nodes / {latest.summary.edgesCount} edges
                    </dd>
                  </div>
                  <div className="status-meta-row">
                    <dt>Call graph edges</dt>
                    <dd>{latest.summary.callEdgesCount ?? latest.callGraph?.length ?? 0}</dd>
                  </div>
                  <div className="status-meta-row">
                    <dt>Directories / tests</dt>
                    <dd>
                      {latest.fileStructure?.totalDirectories ?? 0} dirs /{' '}
                      {latest.summary.testFilesCount ?? latest.fileStructure?.testFiles.length ?? 0}{' '}
                      tests
                    </dd>
                  </div>
                </dl>
              </article>

              <article className="status-card" data-testid="analysis-symbols-card">
                <h3 className="feature-card-title">
                  Functions ({latest.functions.length}) &amp; Classes ({latest.classes.length})
                </h3>
                <ul className="org-list">
                  {latest.functions.slice(0, 10).map((fn) => (
                    <li key={`${fn.filePath}-${fn.name}-${fn.lineStart}`} className="org-list-row">
                      <code>{fn.name}({fn.params.join(', ')})</code>
                      <span className="badge">CC {fn.cyclomaticComplexity}</span>
                    </li>
                  ))}
                  {latest.classes.slice(0, 10).map((cls) => (
                    <li key={`${cls.filePath}-${cls.name}`} className="org-list-row">
                      <code>class {cls.name}</code>
                      <span className="badge">{cls.methods.length} methods</span>
                    </li>
                  ))}
                </ul>
              </article>

              <article className="status-card" data-testid="analysis-endpoints-card">
                <h3 className="feature-card-title">
                  Endpoints ({latest.endpoints.length}) &amp; Models ({latest.models.length})
                </h3>
                <ul className="org-list">
                  {latest.endpoints.slice(0, 10).map((ep) => (
                    <li key={`${ep.filePath}-${ep.method}-${ep.path}`} className="org-list-row">
                      <code>
                        {ep.method} {ep.path}
                      </code>
                      <span className="badge">{ep.framework}</span>
                    </li>
                  ))}
                  {latest.models.slice(0, 10).map((model) => (
                    <li key={`${model.filePath}-${model.name}`} className="org-list-row">
                      <code>{model.name}</code>
                      <span className="badge">{model.kind}</span>
                    </li>
                  ))}
                </ul>
              </article>

              <article className="status-card" data-testid="analysis-dependencies-card">
                <h3 className="feature-card-title">
                  Dependencies ({latest.dependencies.length})
                </h3>
                <ul className="org-list">
                  {latest.dependencies.slice(0, 12).map((dep, idx) => (
                    <li key={`${dep.fromFile}-${dep.toModule}-${idx}`} className="org-list-row">
                      <code>
                        {dep.fromFile} → {dep.toModule}
                      </code>
                      <span className="badge">{dep.isInternal ? 'internal' : 'external'}</span>
                    </li>
                  ))}
                </ul>
              </article>
            </div>
          )}

          <article className="status-card" data-testid="impact-analysis-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Changed-Code &amp; Impact Analysis</h3>
              {latestImpact && (
                <span
                  className={
                    latestImpact.riskLevel === 'critical' || latestImpact.riskLevel === 'high'
                      ? 'status-pill status-pill--error'
                      : latestImpact.riskLevel === 'medium'
                        ? 'status-pill status-pill--loading'
                        : 'status-pill status-pill--ok'
                  }
                  data-testid="impact-risk-badge"
                >
                  {latestImpact.riskLevel} ({latestImpact.riskScore}/100)
                </span>
              )}
            </div>
            <div className="invite-form-grid">
              <input
                type="text"
                className="auth-input"
                placeholder="Changed files (comma-separated, optional)"
                aria-label="Changed files for impact analysis"
                value={changedFilesInput}
                data-testid="impact-files-input"
                onChange={(event) => setChangedFilesInput(event.target.value)}
              />
              <button
                type="button"
                className="cta-button cta-button--primary"
                disabled={runningImpact || !selectedRepoId}
                data-testid="run-impact-analysis-button"
                onClick={() => void handleRunImpactAnalysis()}
              >
                {runningImpact ? 'Analyzing impact...' : 'Run Impact Analysis'}
              </button>
            </div>
            {latestImpact && (
              <div data-testid="impact-analysis-results">
                <p className="feature-card-body">
                  Impacted files: <strong>{latestImpact.summary.impactedFilesCount}</strong> ·
                  Transitive dependents:{' '}
                  <strong>{latestImpact.summary.transitiveDependentsCount}</strong> · Symbols:{' '}
                  <strong>{latestImpact.summary.impactedSymbolsCount}</strong> · Endpoints:{' '}
                  <strong>{latestImpact.summary.impactedEndpointsCount}</strong> · Recommended
                  scope: <code>{latestImpact.recommendedScope}</code>
                </p>
                {latestImpact.changedFiles.length > 0 && (
                  <div data-testid="impact-changed-files">
                    <h4 className="feature-card-title">Changed files</h4>
                    <ul className="org-list">
                      {latestImpact.changedFiles.slice(0, 12).map((filePath) => (
                        <li key={filePath} className="org-list-row">
                          <code>{filePath}</code>
                          <span className="badge">direct_change</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {latestImpact.impactedSymbols.length > 0 && (
                  <div data-testid="impact-symbols-list">
                    <h4 className="feature-card-title">Changed &amp; impacted functions/classes</h4>
                    <ul className="org-list">
                      {latestImpact.impactedSymbols.slice(0, 12).map((sym, idx) => (
                        <li key={`${sym.filePath}-${sym.name}-${idx}`} className="org-list-row">
                          <code>
                            {sym.nodeType} {sym.name} ({sym.filePath})
                          </code>
                          <span className="badge">{sym.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {latestImpact.impactedFiles.length > 0 && (
                  <div data-testid="impact-modules-list">
                    <h4 className="feature-card-title">Affected modules</h4>
                    <ul className="org-list">
                      {latestImpact.impactedFiles.slice(0, 12).map((mod) => (
                        <li key={mod.path} className="org-list-row">
                          <code>{mod.path}</code>
                          <span className="badge">
                            {mod.reason} (depth {mod.depth})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {latestImpact.impactedTests.length > 0 && (
                  <ul className="org-list" data-testid="impact-tests-list">
                    {latestImpact.impactedTests.slice(0, 10).map((item) => (
                      <li key={`${item.category}-${item.target}`} className="org-list-row">
                        <code>{item.target}</code>
                        <span className="badge">{item.category}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>
        </>
      )}
    </section>
  );
}
