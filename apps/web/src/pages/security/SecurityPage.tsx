import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  listSecurityScans,
  runSecurityScan,
  type SecurityEnvironment,
  type SecurityScanResponse,
} from './securityApi';

export interface SecurityPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

function severityPill(severity: string): string {
  if (severity === 'critical' || severity === 'high' || severity === 'blocked') {
    return 'status-pill status-pill--error';
  }
  if (severity === 'medium') return 'status-pill status-pill--loading';
  return 'status-pill status-pill--ok';
}

export function SecurityPage({
  currentUser,
  sessionLoading,
  onNavigateLogin,
  onNavigateRegister,
  onNavigateHome,
}: SecurityPageProps) {
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [environment, setEnvironment] = useState<SecurityEnvironment>('staging');
  const [targetUrl, setTargetUrl] = useState('');
  const [authorized, setAuthorized] = useState(true);
  const [scans, setScans] = useState<SecurityScanResponse[]>([]);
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
      setScans([]);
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
          setScans([]);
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
    void listSecurityScans(selectedRepoId, controller.signal)
      .then((items) => setScans(items))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load security scans.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const handleRunScan = async () => {
    if (!selectedRepoId) {
      setError('Select a repository to run a security scan.');
      return;
    }
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const created = await runSecurityScan(selectedRepoId, {
        environment,
        ...(targetUrl.trim() ? { targetUrl: targetUrl.trim() } : {}),
        authorized,
        destructiveTestingRequested: false,
        scanners: ['semgrep', 'gitleaks', 'osv-scanner', 'trivy'],
        sourceFiles: [
          {
            path: 'src/sample.controller.ts',
            content: 'const q = `SELECT * FROM items WHERE id = ${id}`;',
          },
        ],
        dependencies: [{ name: 'lodash', version: '4.17.15', filePath: 'package.json' }],
      });
      setScans((prev) => [created, ...prev]);
      setNotice(created.report.headline);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run security scan.');
    } finally {
      setRunning(false);
    }
  };

  const latest = scans[0] ?? null;

  if (!currentUser && !sessionLoading) {
    return (
      <section className="module-page" data-testid="module-page-security">
        <div className="module-page-header">
          <div className="hero-badge-row">
            <span className="badge">Module M</span>
          </div>
          <h2 className="module-page-title">Security</h2>
          <p className="module-page-description">
            Run Semgrep, Gitleaks, OSV-Scanner, and Trivy checks under safe, authorized-only
            execution policies.
          </p>
        </div>
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">Sign in to run security scans</h3>
          <p className="feature-card-body">
            Authenticate to inspect confirmed vulnerabilities, secrets, and AI-flagged potential
            risks.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-button"
              data-testid="security-signin-cta"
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
    <section className="module-page" data-testid="module-page-security">
      <div className="module-page-header">
        <div className="hero-badge-row">
          <span className="badge">Module M</span>
          {latest && (
            <span className={severityPill(latest.status)} data-testid="security-status-badge">
              {latest.status}
            </span>
          )}
        </div>
        <h2 className="module-page-title">Security</h2>
        <p className="module-page-description">
          Semgrep, Gitleaks, OSV-Scanner, and Trivy analysis with non-destructive production
          safeguards.
        </p>
      </div>

      {notice && (
        <div className="auth-alert auth-alert--success" role="status" data-testid="security-notice">
          <span>{notice}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="security-error">
          <span>{error}</span>
          <button type="button" className="auth-inline-toggle" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="panel-card" data-testid="security-controls-card">
        <h3 className="feature-card-title">Configure security scan</h3>
        <div className="form-grid">
          <label className="form-field">
            <span>Organization</span>
            <select
              value={selectedOrgId}
              data-testid="security-org-select"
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
              data-testid="security-repo-select"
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
            <span>Environment</span>
            <select
              value={environment}
              data-testid="security-env-select"
              onChange={(e) => setEnvironment(e.target.value as SecurityEnvironment)}
            >
              <option value="local">local</option>
              <option value="dev">dev</option>
              <option value="staging">staging</option>
              <option value="ci">ci</option>
              <option value="production">production (passive only)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Optional Target URL</span>
            <input
              type="url"
              placeholder="https://staging.example.com"
              value={targetUrl}
              data-testid="security-target-input"
              onChange={(e) => setTargetUrl(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>
              <input
                type="checkbox"
                checked={authorized}
                data-testid="security-authorized-checkbox"
                onChange={(e) => setAuthorized(e.target.checked)}
              />{' '}
              Authorized non-destructive scan
            </span>
          </label>
        </div>
        <div className="hero-actions" style={{ marginTop: '1rem' }}>
          <button
            type="button"
            className="primary-button"
            data-testid="run-security-scan-button"
            disabled={running || !selectedRepoId}
            onClick={() => void handleRunScan()}
          >
            {running ? 'Scanning...' : 'Run Security Scan'}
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
        <div className="panel-card" data-testid="security-loading">
          Loading security scans...
        </div>
      ) : !latest ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">No security scans yet</h3>
          <p className="feature-card-body">
            Start a scan above to detect secrets, insecure configurations, SQLi/XSS risks, auth
            gaps, and vulnerable dependencies.
          </p>
        </div>
      ) : (
        <div className="panel-card" data-testid="security-report-card">
          <h3 className="feature-card-title">Latest Security Findings</h3>
          <p data-testid="security-report-headline">{latest.report.headline}</p>
          <div className="status-grid" data-testid="security-summary-grid">
            <div className="status-card">
              <span className="status-label">Total Findings</span>
              <strong>{latest.summary.totalFindings}</strong>
            </div>
            <div className="status-card">
              <span className="status-label">Confirmed</span>
              <strong>{latest.summary.confirmedCount}</strong>
            </div>
            <div className="status-card">
              <span className="status-label">AI Potential</span>
              <strong>{latest.summary.aiPotentialCount}</strong>
            </div>
            <div className="status-card">
              <span className="status-label">Risk Score</span>
              <strong>{latest.summary.riskScore}/100</strong>
            </div>
          </div>

          <ul data-testid="security-findings-list" style={{ marginTop: '1rem' }}>
            {latest.findings.map((f) => (
              <li key={f.id} data-testid={`security-finding-${f.id}`}>
                <span className={severityPill(f.severity)}>{f.severity}</span>{' '}
                <strong>{f.title}</strong> [{f.scanner} / {f.category}] —{' '}
                <span>{f.kind === 'confirmed_failure' ? 'Confirmed' : 'AI Potential'}</span>
                <div>
                  {f.filePath}
                  {f.lineStart ? `:${f.lineStart}` : ''} — {f.remediation}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
