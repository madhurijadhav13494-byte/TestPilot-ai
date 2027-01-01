import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  ALL_TEST_CATEGORIES,
  createTestGeneration,
  listTestGenerations,
  reviewTestGeneration,
  saveApprovedTests,
  type TestCategory,
  type TestGenerationResponse,
} from './generationApi';

export interface GenerationPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function statusPill(status: string): string {
  if (status === 'valid' || status === 'approved' || status === 'validated') {
    return 'status-pill status-pill--ok';
  }
  if (status === 'invalid' || status === 'rejected') {
    return 'status-pill status-pill--error';
  }
  return 'status-pill status-pill--loading';
}

export function GenerationPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: GenerationPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<TestCategory[]>([
    ...ALL_TEST_CATEGORIES,
  ]);
  const [framework, setFramework] = useState('');
  const [requirementsText, setRequirementsText] = useState('');
  const [generations, setGenerations] = useState<TestGenerationResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [busyTestId, setBusyTestId] = useState<string | null>(null);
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
      setGenerations([]);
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
          setGenerations([]);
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
    void listTestGenerations(selectedRepoId, controller.signal)
      .then((items) => setGenerations(items))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load test generations.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const toggleCategory = (cat: TestCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat],
    );
  };

  const handleGenerate = async () => {
    if (!selectedRepoId || selectedCategories.length === 0) {
      setError('Select a repository and at least one test category.');
      return;
    }
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const requirements = requirementsText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const created = await createTestGeneration(selectedRepoId, {
        categories: selectedCategories,
        ...(framework ? { framework } : {}),
        ...(requirements.length > 0 ? { requirements } : {}),
      });
      setGenerations((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
      setNotice(
        `Generated ${created.generatedTests.length} test(s) using ${created.framework} (${created.validationStatus}).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate tests.');
    } finally {
      setGenerating(false);
    }
  };

  const handleReview = async (
    generationId: string,
    status: 'approved' | 'rejected',
    testId?: string,
  ) => {
    if (!selectedRepoId) return;
    setBusyTestId(testId ?? generationId);
    setError(null);
    try {
      const updated = await reviewTestGeneration(selectedRepoId, generationId, { status, testId });
      setGenerations((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setNotice(`Marked ${testId ? 'test case' : 'generation batch'} as ${status}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update review status.');
    } finally {
      setBusyTestId(null);
    }
  };

  const handleSaveApproved = async (generationId: string) => {
    if (!selectedRepoId) return;
    setBusyTestId(`save-${generationId}`);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveApprovedTests(selectedRepoId, generationId);
      setNotice(
        `Saved ${saved.savedCount} approved test(s) to repository (skipped ${saved.skippedUnapprovedCount} unapproved).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save approved tests.');
    } finally {
      setBusyTestId(null);
    }
  };

  const latest = generations[0] ?? null;

  return (
    <section
      className="module-page"
      data-testid="module-page-test-generation"
      aria-labelledby="module-heading-test-generation"
    >
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module D</span>
          {latest && (
            <span className={statusPill(latest.validationStatus)} data-testid="generation-validation-status">
              {latest.validationStatus}
            </span>
          )}
        </div>
        <h2 id="module-heading-test-generation" className="module-page-title">
          Test Generation
        </h2>
        <p className="module-page-description">
          Generate framework-compatible tests across all 9 categories using repository conventions,
          review validation status and assertion basis, and approve or reject test cases.
        </p>
      </div>

      {!currentUser ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to generate tests</h3>
          <p className="feature-card-body">
            Generated test suites and review queues are scoped to your organization repositories.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="cta-button cta-button--primary"
              data-testid="generation-signin-cta"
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
            <div className="auth-alert auth-alert--success" role="status" data-testid="generation-notice">
              <span>{notice}</span>
            </div>
          )}
          {error && (
            <div className="auth-alert auth-alert--error" role="alert" data-testid="generation-error">
              <span>{error}</span>
            </div>
          )}

          <article className="status-card" data-testid="generation-controls-card">
            <div className="status-card-header">
              <h3 className="feature-card-title">Configure test generation</h3>
              <span className="badge">{selectedCategories.length} categories</span>
            </div>
            <div className="invite-form-grid">
              <select
                className="auth-input role-select"
                aria-label="Select organization"
                value={selectedOrgId}
                data-testid="generation-org-select"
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
                data-testid="generation-repo-select"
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
                aria-label="Framework override"
                value={framework}
                data-testid="generation-framework-select"
                onChange={(event) => setFramework(event.target.value)}
              >
                <option value="">Auto-detect from analysis</option>
                <option value="vitest">Vitest</option>
                <option value="jest">Jest</option>
                <option value="pytest">Pytest</option>
                <option value="go-test">Go test</option>
                <option value="playwright">Playwright</option>
              </select>
              <button
                type="button"
                className="cta-button cta-button--primary"
                disabled={generating || !selectedRepoId}
                data-testid="generate-tests-button"
                onClick={() => void handleGenerate()}
              >
                {generating ? 'Generating...' : 'Generate Tests'}
              </button>
            </div>
            <div className="hero-badge-row" data-testid="generation-categories">
              {ALL_TEST_CATEGORIES.map((cat) => (
                <label key={cat} className="module-planned-item">
                  <input
                    type="checkbox"
                    checked={selectedCategories.includes(cat)}
                    data-testid={`generation-cat-${cat}`}
                    onChange={() => toggleCategory(cat)}
                  />{' '}
                  {cat}
                </label>
              ))}
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <label className="feature-card-body" htmlFor="generation-requirements-input">
                Optional requirements / acceptance criteria (one per line for oracle validation)
              </label>
              <textarea
                id="generation-requirements-input"
                className="auth-input"
                rows={2}
                placeholder="e.g. FR-019: GET /smoke returns 200 with ok status"
                value={requirementsText}
                data-testid="generation-requirements-input"
                onChange={(event) => setRequirementsText(event.target.value)}
                style={{ width: '100%', marginTop: '0.35rem', resize: 'vertical' }}
              />
            </div>
          </article>

          {loading ? (
            <div className="module-empty-state" data-testid="generation-loading">
              <div className="auth-alert auth-alert--loading" role="status">
                Loading generated tests...
              </div>
            </div>
          ) : !latest ? (
            <div className="module-empty-state" data-testid="module-empty-state">
              <h3 className="feature-card-title">No test generations yet</h3>
              <p className="feature-card-body">
                Choose a repository and categories above to generate reviewable tests grounded in
                analysis context.
              </p>
            </div>
          ) : (
            <article className="status-card" data-testid="generation-review-card">
              <div className="status-card-header">
                <div>
                  <h3 className="feature-card-title">
                    Generated suite ({latest.generatedTests.length} tests)
                  </h3>
                  <p className="feature-card-body">
                    Conventions: {latest.conventionsUsed.framework} ·{' '}
                    {latest.conventionsUsed.primaryLanguage} · quotes:{' '}
                    {latest.conventionsUsed.quoteStyle} · suffix:{' '}
                    {latest.conventionsUsed.testFileSuffix}
                  </p>
                </div>
                <div className="hero-actions">
                  <span className={statusPill(latest.status)}>{latest.status}</span>
                  <button
                    type="button"
                    className="refresh-button"
                    disabled={busyTestId === latest.id}
                    data-testid="generation-approve-all"
                    onClick={() => void handleReview(latest.id, 'approved')}
                  >
                    Approve All
                  </button>
                  <button
                    type="button"
                    className="cta-button cta-button--primary"
                    disabled={busyTestId === `save-${latest.id}`}
                    data-testid="generation-save-approved"
                    onClick={() => void handleSaveApproved(latest.id)}
                  >
                    Save Approved
                  </button>
                </div>
              </div>

              <ul className="org-list" data-testid="generated-tests-list">
                {latest.generatedTests.map((tc) => {
                  const oracleRecord = latest.assertionBasisRecords?.find(
                    (rec) => rec.testId === tc.id,
                  );
                  return (
                    <li key={tc.id} className="org-list-row" data-testid={`generated-test-${tc.id}`}>
                      <div style={{ width: '100%' }}>
                        <div className="hero-badge-row">
                          <span className="badge">{tc.category}</span>
                          <span className={statusPill(tc.validationStatus)}>
                            {tc.validationStatus}
                          </span>
                          <span className={statusPill(tc.reviewStatus)}>{tc.reviewStatus}</span>
                          {oracleRecord && (
                            <span
                              className={statusPill(
                                oracleRecord.valid && !oracleRecord.isTautological
                                  ? 'valid'
                                  : 'invalid',
                              )}
                              data-testid={`oracle-confidence-${tc.id}`}
                            >
                              oracle: {oracleRecord.confidence}
                            </span>
                          )}
                          <strong>{tc.title}</strong>
                        </div>
                        <p className="feature-card-body">
                          File: <code>{tc.filePath}</code> · Target: <code>{tc.targetSymbol}</code>
                        </p>
                        <p
                          className="feature-card-body"
                          data-testid={`assertion-basis-${tc.category}`}
                        >
                          <strong>Assertion basis:</strong> {tc.assertionBasis}
                        </p>
                        {oracleRecord && (
                          <div
                            data-testid={`assertion-oracle-panel-${tc.id}`}
                            style={{
                              margin: 'var(--space-2) var(--space-0)',
                              padding: 'var(--space-2-5) var(--space-3)',
                              borderRadius: 'var(--radius-base)',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-secondary)',
                            }}
                          >
                            <div
                              className="hero-badge-row"
                              style={{ marginBottom: 'var(--space-1-5)' }}
                            >
                              <strong style={{ fontSize: 'var(--font-size-sm-tight)' }}>
                                Oracle Validation:
                              </strong>
                              {oracleRecord.oracleSources.map((source) => (
                                <span key={source} className="badge">
                                  {source.replace(/_/g, ' ')}
                                </span>
                              ))}
                              {oracleRecord.isTautological && (
                                <span className="status-pill status-pill--error">tautological</span>
                              )}
                              {oracleRecord.isIndependent && !oracleRecord.isTautological && (
                                <span className="status-pill status-pill--ok">independent</span>
                              )}
                            </div>
                            <ul
                              style={{
                                margin: 'var(--space-0)',
                                paddingLeft: 'var(--space-4-5)',
                                fontSize: 'var(--font-size-sm-tight)',
                              }}
                            >
                              {oracleRecord.checks.map((check, idx) => (
                                <li key={`${check.source}-${idx}`}>
                                  <strong>{check.source.replace(/_/g, ' ')}</strong>:{' '}
                                  {check.passed ? 'PASS' : 'WARN'} — {check.evidence}
                                  {check.note ? ` (${check.note})` : ''}
                                </li>
                              ))}
                            </ul>
                            {oracleRecord.warnings.length > 0 && (
                              <p
                                className="feature-card-body"
                                style={{
                                  color: 'var(--status-err-text)',
                                  marginTop: 'var(--space-1-5)',
                                }}
                              >
                                Warnings: {oracleRecord.warnings.join(' · ')}
                              </p>
                            )}
                          </div>
                        )}
                        <pre
                          style={{
                            overflowX: 'auto',
                            padding: 'var(--space-3)',
                            borderRadius: 'var(--radius-base)',
                            background: 'var(--bg-tertiary)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: 'var(--font-size-xs)',
                          }}
                        >
                          <code>{tc.code}</code>
                        </pre>
                        <div className="hero-actions">
                          <button
                            type="button"
                            className="refresh-button"
                            disabled={busyTestId === tc.id}
                            onClick={() => void handleReview(latest.id, 'approved', tc.id)}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="refresh-button"
                            disabled={busyTestId === tc.id}
                            onClick={() => void handleReview(latest.id, 'rejected', tc.id)}
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </article>
          )}
        </>
      )}
    </section>
  );
}
