import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../../auth';
import { listOrganizations, type OrganizationSummary } from '../../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../../repos/reposApi';
import { searchKnowledgeGraph, type GraphSearchResponse } from '../analysisApi';

export interface KnowledgeGraphPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onBack: () => void;
  onNavigateLogin: () => void;
}

export function KnowledgeGraphPage({
  currentUser,
  sessionLoading,
  onBack,
  onNavigateLogin,
}: KnowledgeGraphPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [query, setQuery] = useState('');
  const [nodeType, setNodeType] = useState('all');
  const [language, setLanguage] = useState('');
  const [result, setResult] = useState<GraphSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (sessionLoading || !currentUser) return;
    const controller = new AbortController();
    void listOrganizations(controller.signal)
      .then((orgs) => {
        setOrganizations(orgs);
        if (orgs.length > 0) setSelectedOrgId(orgs[0].orgId);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load organizations.');
      });
    return () => controller.abort();
  }, [currentUser, sessionLoading]);

  useEffect(() => {
    if (!currentUser || !selectedOrgId) return;
    const controller = new AbortController();
    void listRepositories(selectedOrgId, controller.signal)
      .then((repos) => {
        setRepositories(repos);
        setSelectedRepoId(repos[0]?.id ?? '');
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load repositories.');
      });
    return () => controller.abort();
  }, [currentUser, selectedOrgId]);

  const handleSearch = useCallback(async () => {
    if (!selectedRepoId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await searchKnowledgeGraph(selectedRepoId, {
        q: query,
        nodeType,
        language,
      });
      setResult(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to search knowledge graph.');
    } finally {
      setLoading(false);
    }
  }, [selectedRepoId, query, nodeType, language]);

  useEffect(() => {
    if (currentUser && selectedRepoId) {
      void handleSearch();
    }
  }, [currentUser, selectedRepoId, handleSearch]);

  if (!currentUser) {
    return (
      <section className="module-page" data-testid="graph-search-page">
        <div className="module-empty-state">
          <h2 className="feature-card-title">Sign in required</h2>
          <p className="feature-card-body">Sign in to search repository knowledge graphs.</p>
          <button type="button" className="cta-button cta-button--primary" onClick={onNavigateLogin}>
            Sign in
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="module-page"
      data-testid="graph-search-page"
      aria-labelledby="graph-search-heading"
    >
      <div className="module-page-header">
        <div className="hero-actions">
          <button
            type="button"
            className="refresh-button"
            data-testid="back-to-analysis"
            onClick={onBack}
          >
            ← Back to Code Analysis
          </button>
        </div>
        <h2 id="graph-search-heading" className="module-page-title">
          Knowledge Graph Search
        </h2>
        <p className="module-page-description">
          Query persisted code nodes and relationships across files, functions, classes, API
          endpoints, models, and modules.
        </p>
      </div>

      <article className="status-card" data-testid="graph-search-controls">
        <div className="invite-form-grid">
          <select
            className="auth-input role-select"
            aria-label="Select organization"
            value={selectedOrgId}
            data-testid="graph-org-select"
            onChange={(event) => setSelectedOrgId(event.target.value)}
          >
            {organizations.map((org) => (
              <option key={org.orgId} value={org.orgId}>
                {org.name}
              </option>
            ))}
          </select>
          <select
            className="auth-input role-select"
            aria-label="Select repository"
            value={selectedRepoId}
            data-testid="graph-repo-select"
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
            placeholder="Search symbol or file path..."
            aria-label="Search query"
            value={query}
            data-testid="graph-query-input"
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className="auth-input role-select"
            aria-label="Node type filter"
            value={nodeType}
            data-testid="graph-node-type-select"
            onChange={(event) => setNodeType(event.target.value)}
          >
            <option value="all">All node types</option>
            <option value="file">File</option>
            <option value="module">Module</option>
            <option value="function">Function</option>
            <option value="class">Class</option>
            <option value="endpoint">Endpoint</option>
            <option value="model">Model</option>
            <option value="test">Test</option>
          </select>
          <input
            type="text"
            className="auth-input"
            placeholder="Language (e.g. TypeScript)"
            aria-label="Language filter"
            value={language}
            data-testid="graph-language-input"
            onChange={(event) => setLanguage(event.target.value)}
          />
          <button
            type="button"
            className="cta-button cta-button--primary"
            disabled={loading || !selectedRepoId}
            data-testid="graph-search-submit"
            onClick={() => void handleSearch()}
          >
            {loading ? 'Searching...' : 'Search'}
          </button>
        </div>
      </article>

      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="graph-search-error">
          <span>{error}</span>
        </div>
      )}

      {!result || result.nodes.length === 0 ? (
        <div className="module-empty-state" data-testid="graph-search-empty">
          <h3 className="feature-card-title">No matching nodes found</h3>
          <p className="feature-card-body">
            Run code analysis on a repository or adjust your search query and filters.
          </p>
        </div>
      ) : (
        <article className="status-card" data-testid="graph-results-card">
          <div className="status-card-header">
            <h3 className="feature-card-title">Matching nodes</h3>
            <span className="badge">
              {result.totalNodes} nodes · {result.edges.length} edges
            </span>
          </div>
          <ul className="org-list" data-testid="graph-nodes-list">
            {result.nodes.map((node) => {
              const nodeEdges = result.edges.filter(
                (edge) => edge.sourceNodeId === node.id || edge.targetNodeId === node.id,
              );
              return (
                <li key={node.id} className="org-list-row" data-testid={`graph-node-${node.id}`}>
                  <div>
                    <div className="hero-badge-row">
                      <span className="badge">{node.nodeType}</span>
                      <strong>{node.name}</strong>
                      {node.language && <span className="module-planned-item">{node.language}</span>}
                      {nodeEdges.length > 0 && (
                        <span className="badge">{nodeEdges.length} connections</span>
                      )}
                    </div>
                    <p className="feature-card-body">
                      <code>{node.filePath}</code>
                      {node.lineStart ? `:${node.lineStart}` : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </article>
      )}
    </section>
  );
}
