import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FindingConfidenceBadge,
  FindingKindBadge,
  findingItemClassName,
} from '../../components';
import type { AuthUser } from '../auth';
import { listOrganizations, type OrganizationSummary } from '../orgs/orgsApi';
import { listRepositories, type RepositorySummary } from '../repos/reposApi';
import {
  getSecurityScanFindings,
  listSecurityScans,
  runSecurityScan,
  type EnabledSecurityScanner,
  type SecurityEnvironment,
  type SecurityFinding,
  type SecurityFindingsFilter,
  type SecurityScanResponse,
} from './securityApi';

export interface SecurityPageProps {
  currentUser: AuthUser | null;
  sessionLoading: boolean;
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

const ALL_SCANNERS: Array<{ id: EnabledSecurityScanner; label: string }> = [
  { id: 'semgrep', label: 'Semgrep (SAST: SQLi, XSS, auth, config)' },
  { id: 'gitleaks', label: 'Gitleaks (Secrets & credentials)' },
  { id: 'osv-scanner', label: 'OSV-Scanner (Dependency CVEs)' },
  { id: 'trivy', label: 'Trivy (Containers & Dockerfiles)' },
];

const DEFAULT_SOURCE_SNIPPET = [
  'const q = `SELECT * FROM items WHERE id = ${id}`;',
  'el.innerHTML = userInput;',
  'const claims = jwt.decode(token);',
  'app.use(cors({ origin: "*" }));',
].join('\n');

const DEFAULT_DEPS_INPUT = 'lodash@4.17.15\njsonwebtoken@8.5.1';
const DEFAULT_CONTAINERS_INPUT = 'myorg/api:latest';

function severityPill(severity: string): string {
  if (severity === 'critical' || severity === 'high' || severity === 'blocked') {
    return 'status-pill status-pill--error';
  }
  if (severity === 'medium' || severity === 'skipped') return 'status-pill status-pill--loading';
  return 'status-pill status-pill--ok';
}

function parseDependencyLines(raw: string): Array<{ name: string; version: string; filePath: string }> {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.lastIndexOf('@');
      if (idx <= 0) return { name: line, version: 'latest', filePath: 'package.json' };
      return {
        name: line.slice(0, idx).trim(),
        version: line.slice(idx + 1).trim(),
        filePath: 'package.json',
      };
    });
}

function parseContainerLines(raw: string): Array<{ image: string; filePath: string }> {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((image) => ({ image, filePath: 'docker-compose.yml' }));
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
  const [branch, setBranch] = useState('main');
  const [targetUrl, setTargetUrl] = useState('');
  const [allowedHosts, setAllowedHosts] = useState('');
  const [authorized, setAuthorized] = useState(true);
  const [destructiveRequested, setDestructiveRequested] = useState(false);
  const [selectedScanners, setSelectedScanners] = useState<EnabledSecurityScanner[]>([
    'semgrep',
    'gitleaks',
    'osv-scanner',
    'trivy',
  ]);
  const [sourcePath, setSourcePath] = useState('src/sample.controller.ts');
  const [sourceContent, setSourceContent] = useState(DEFAULT_SOURCE_SNIPPET);
  const [depsInput, setDepsInput] = useState(DEFAULT_DEPS_INPUT);
  const [containersInput, setContainersInput] = useState(DEFAULT_CONTAINERS_INPUT);

  const [scans, setScans] = useState<SecurityScanResponse[]>([]);
  const [selectedScanId, setSelectedScanId] = useState('');
  const [filters, setFilters] = useState<SecurityFindingsFilter>({});
  const [filteredFindings, setFilteredFindings] = useState<SecurityFinding[] | null>(null);
  const [filtering, setFiltering] = useState(false);

  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const scansMutationSeqRef = useRef(0);
  const selectedRepoIdRef = useRef(selectedRepoId);
  selectedRepoIdRef.current = selectedRepoId;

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
      setSelectedScanId('');
      setFilteredFindings(null);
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
          setSelectedScanId('');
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
    const repoId = selectedRepoId;
    const mutationSeqAtStart = scansMutationSeqRef.current;
    setLoading(true);
    void listSecurityScans(repoId, controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        const mutatedDuringFetch = scansMutationSeqRef.current !== mutationSeqAtStart;
        setScans((prev) => {
          if (!mutatedDuringFetch) return items;
          const existingIds = new Set(items.map((s) => s.id));
          const newer = prev.filter((s) => s.repositoryId === repoId && !existingIds.has(s.id));
          return [...newer, ...items];
        });
        if (!mutatedDuringFetch) {
          setSelectedScanId((prev) =>
            prev && items.some((s) => s.id === prev) ? prev : (items[0]?.id ?? ''),
          );
          setFilters({});
          setFilteredFindings(null);
        } else {
          setSelectedScanId((prev) => prev || items[0]?.id || '');
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Unable to load security scans.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [currentUser, selectedRepoId]);

  const activeScan = scans.find((s) => s.id === selectedScanId) ?? scans[0] ?? null;
  const activeScanId = activeScan?.id ?? '';

  const hasActiveFilter = Boolean(
    filters.severity || filters.category || filters.scanner || filters.kind,
  );

  useEffect(() => {
    if (!activeScanId || !hasActiveFilter) {
      setFilteredFindings(null);
      return;
    }
    const controller = new AbortController();
    setFiltering(true);
    void getSecurityScanFindings(activeScanId, filters, controller.signal)
      .then((res) => setFilteredFindings(res.findings))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to filter security findings.');
      })
      .finally(() => setFiltering(false));
    return () => controller.abort();
  }, [activeScanId, filters, hasActiveFilter]);

  const toggleScanner = (scanner: EnabledSecurityScanner) => {
    setSelectedScanners((prev) =>
      prev.includes(scanner) ? prev.filter((item) => item !== scanner) : [...prev, scanner],
    );
  };

  const handleRunScan = async () => {
    if (!selectedRepoId) {
      setError('Select a repository to run a security scan.');
      return;
    }
    if (selectedScanners.length === 0) {
      setError('Select at least one security scanner.');
      return;
    }
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const sourceFiles: Array<{ path: string; content: string }> = [];
      if (sourcePath.trim() && sourceContent.trim()) {
        sourceFiles.push({ path: sourcePath.trim(), content: sourceContent });
      }
      sourceFiles.push({
        path: 'Dockerfile',
        content: 'FROM node:latest\nCMD ["node", "dist/main.js"]',
      });
      const parsedHosts = allowedHosts
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
      const repoIdForScan = selectedRepoId;
      const created = await runSecurityScan(repoIdForScan, {
        environment,
        branch: branch.trim() || 'main',
        ...(targetUrl.trim() ? { targetUrl: targetUrl.trim() } : {}),
        ...(parsedHosts.length > 0 ? { allowedHosts: parsedHosts } : {}),
        authorized,
        destructiveTestingRequested: destructiveRequested,
        scanners: selectedScanners,
        sourceFiles,
        dependencies: parseDependencyLines(depsInput),
        containers: parseContainerLines(containersInput),
      });
      if (selectedRepoIdRef.current === repoIdForScan) {
        scansMutationSeqRef.current += 1;
        setScans((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
        setSelectedScanId(created.id);
        setFilters({});
        setFilteredFindings(null);
        setLoading(false);
        setNotice(created.report.headline);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run security scan.');
    } finally {
      setRunning(false);
    }
  };

  const displayedFindings = activeScan ? (filteredFindings ?? activeScan.findings) : [];
  const scannerResults = activeScan?.scannerResults ?? activeScan?.report.scannerResults ?? [];
  const checkCoverage = activeScan?.checkCoverage ?? activeScan?.report.checkCoverage ?? [];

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
          {activeScan && (
            <span className={severityPill(activeScan.status)} data-testid="security-status-badge">
              {activeScan.status}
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
            <span>Branch</span>
            <input
              type="text"
              value={branch}
              data-testid="security-branch-input"
              onChange={(e) => setBranch(e.target.value)}
            />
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
            <span>Allowed Hosts (comma-separated)</span>
            <input
              type="text"
              placeholder="staging.example.com"
              value={allowedHosts}
              data-testid="security-allowed-hosts-input"
              onChange={(e) => setAllowedHosts(e.target.value)}
            />
          </label>
        </div>

        <fieldset
          style={{
            marginTop: 'var(--space-4)',
            border: '1px solid var(--border-color)',
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius-base)',
          }}
        >
          <legend>Enabled scanners</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
            {ALL_SCANNERS.map((scanner) => (
              <label key={scanner.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <input
                  type="checkbox"
                  checked={selectedScanners.includes(scanner.id)}
                  data-testid={`security-scanner-checkbox-${scanner.id}`}
                  onChange={() => toggleScanner(scanner.id)}
                />
                <span>{scanner.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="form-grid" style={{ marginTop: '1rem' }}>
          <label className="form-field">
            <span>Source file path</span>
            <input
              type="text"
              value={sourcePath}
              data-testid="security-source-path-input"
              onChange={(e) => setSourcePath(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Dependencies (name@version per line)</span>
            <textarea
              rows={2}
              value={depsInput}
              data-testid="security-dependencies-input"
              onChange={(e) => setDepsInput(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Container images (one per line)</span>
            <input
              type="text"
              value={containersInput}
              data-testid="security-containers-input"
              onChange={(e) => setContainersInput(e.target.value)}
            />
          </label>
        </div>
        <label className="form-field" style={{ marginTop: '0.75rem' }}>
          <span>Source snippet to scan</span>
          <textarea
            rows={3}
            value={sourceContent}
            data-testid="security-source-content-input"
            onChange={(e) => setSourceContent(e.target.value)}
          />
        </label>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', marginTop: '0.75rem' }}>
          <label>
            <input
              type="checkbox"
              checked={authorized}
              data-testid="security-authorized-checkbox"
              onChange={(e) => setAuthorized(e.target.checked)}
            />{' '}
            Authorized non-destructive scan
          </label>
          <label>
            <input
              type="checkbox"
              checked={destructiveRequested}
              data-testid="security-destructive-checkbox"
              onChange={(e) => setDestructiveRequested(e.target.checked)}
            />{' '}
            Request destructive probes (blocked in production)
          </label>
        </div>

        <div className="hero-actions" style={{ marginTop: '1rem' }}>
          <button
            type="button"
            className="primary-button"
            data-testid="run-security-scan-button"
            disabled={running || !selectedRepoId || selectedScanners.length === 0}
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
      ) : !activeScan ? (
        <div className="module-empty-state" data-testid="module-empty-state">
          <h3 className="feature-card-title">No security scans yet</h3>
          <p className="feature-card-body">
            Start a scan above to detect secrets, insecure configurations, SQLi/XSS risks, auth
            gaps, and vulnerable dependencies.
          </p>
        </div>
      ) : (
        <>
          {scans.length > 1 && (
            <div className="panel-card" data-testid="security-history-card">
              <label className="form-field">
                <span>Scan history</span>
                <select
                  value={activeScan.id}
                  data-testid="security-history-select"
                  onChange={(e) => {
                    setSelectedScanId(e.target.value);
                    setFilters({});
                    setFilteredFindings(null);
                  }}
                >
                  {scans.map((scan) => (
                    <option key={scan.id} value={scan.id}>
                      {scan.environment} · {scan.status} · {scan.summary.totalFindings} finding(s) ·{' '}
                      {new Date(scan.createdAt).toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="panel-card" data-testid="security-policy-card">
            <h3 className="feature-card-title">Execution safety policy</h3>
            <div className="status-grid">
              <div className="status-card">
                <span className="status-label">Policy Decision</span>
                <strong>{activeScan.policy.allowed ? 'Allowed' : 'Blocked'}</strong>
              </div>
              <div className="status-card">
                <span className="status-label">Safe Mode</span>
                <strong>{activeScan.policy.safeMode}</strong>
              </div>
              <div className="status-card">
                <span className="status-label">Destructive Probes</span>
                <strong>
                  {activeScan.policy.destructiveTestingBlocked
                    ? 'Blocked by policy'
                    : 'Not requested (safe)'}
                </strong>
              </div>
              <div className="status-card">
                <span className="status-label">Non-Destructive Guarantee</span>
                <strong>{activeScan.policy.nonDestructiveGuaranteed === false ? 'Review' : 'Enforced'}</strong>
              </div>
            </div>
            {activeScan.policy.reasons.length > 0 && (
              <ul style={{ marginTop: '0.75rem' }}>
                {activeScan.policy.reasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            )}
          </div>

          {scannerResults.length > 0 && (
            <div className="panel-card" data-testid="security-scanners-card">
              <h3 className="feature-card-title">Scanner execution summary</h3>
              <div className="status-grid">
                {scannerResults.map((result) => (
                  <div
                    key={result.scanner}
                    className="status-card"
                    data-testid={`security-scanner-result-${result.scanner}`}
                  >
                    <div className="status-card-header">
                      <strong>{result.scanner}</strong>
                      <span className={severityPill(result.status)}>{result.status}</span>
                    </div>
                    <span>{result.findingsCount} finding(s)</span>
                    <code
                      style={{
                        fontSize: 'var(--font-size-xs)',
                        opacity: 0.85,
                        wordBreak: 'break-word',
                      }}
                    >
                      {result.command.join(' ')}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          )}

          {checkCoverage.length > 0 && (
            <div className="panel-card" data-testid="security-check-coverage-card">
              <h3 className="feature-card-title">Security check coverage</h3>
              <div className="status-grid">
                {checkCoverage.map((item) => (
                  <div
                    key={item.key}
                    className="status-card"
                    data-testid={`security-check-${item.key}`}
                  >
                    <span className="status-label">{item.label}</span>
                    <strong>
                      {!item.checked
                        ? 'Skipped'
                        : item.findingsCount === 0
                          ? 'Clean (0)'
                          : `${item.findingsCount} finding(s)`}
                    </strong>
                    <span style={{ fontSize: 'var(--font-size-xs)', opacity: 0.8 }}>
                      {item.confirmedCount} confirmed · {item.aiPotentialCount} AI potential
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="panel-card" data-testid="security-report-card">
            <h3 className="feature-card-title">Latest Security Findings</h3>
            <p data-testid="security-report-headline">{activeScan.report.headline}</p>
            <div className="status-grid" data-testid="security-summary-grid">
              <div className="status-card">
                <span className="status-label">Total Findings</span>
                <strong>{activeScan.summary.totalFindings}</strong>
              </div>
              <div className="status-card">
                <span className="status-label">Confirmed</span>
                <strong>{activeScan.summary.confirmedCount}</strong>
              </div>
              <div className="status-card">
                <span className="status-label">AI Potential</span>
                <strong>{activeScan.summary.aiPotentialCount}</strong>
              </div>
              <div className="status-card">
                <span className="status-label">Risk Score</span>
                <strong>{activeScan.summary.riskScore}/100</strong>
              </div>
            </div>

            {activeScan.report.topRecommendations.length > 0 && (
              <div style={{ marginTop: '1rem' }} data-testid="security-recommendations-list">
                <strong>Top recommendations</strong>
                <ul>
                  {activeScan.report.topRecommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}

            <div
              className="form-grid"
              style={{ marginTop: '1rem' }}
              data-testid="security-findings-filters"
            >
              <label className="form-field">
                <span>Filter by severity</span>
                <select
                  value={filters.severity ?? ''}
                  data-testid="security-filter-severity"
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, severity: e.target.value || undefined }))
                  }
                >
                  <option value="">All severities</option>
                  <option value="critical">critical</option>
                  <option value="high">high</option>
                  <option value="medium">medium</option>
                  <option value="low">low</option>
                  <option value="info">info</option>
                </select>
              </label>
              <label className="form-field">
                <span>Filter by scanner</span>
                <select
                  value={filters.scanner ?? ''}
                  data-testid="security-filter-scanner"
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, scanner: e.target.value || undefined }))
                  }
                >
                  <option value="">All scanners</option>
                  <option value="semgrep">semgrep</option>
                  <option value="gitleaks">gitleaks</option>
                  <option value="osv-scanner">osv-scanner</option>
                  <option value="trivy">trivy</option>
                  <option value="policy-engine">policy-engine</option>
                </select>
              </label>
              <label className="form-field">
                <span>Filter by category</span>
                <select
                  value={filters.category ?? ''}
                  data-testid="security-filter-category"
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, category: e.target.value || undefined }))
                  }
                >
                  <option value="">All categories</option>
                  <option value="sql_injection">sql_injection</option>
                  <option value="xss">xss</option>
                  <option value="secret">secret</option>
                  <option value="auth">auth</option>
                  <option value="insecure_config">insecure_config</option>
                  <option value="dependency_vulnerability">dependency_vulnerability</option>
                  <option value="container_vulnerability">container_vulnerability</option>
                  <option value="other">other</option>
                </select>
              </label>
              <label className="form-field">
                <span>Filter by kind</span>
                <select
                  value={filters.kind ?? ''}
                  data-testid="security-filter-kind"
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, kind: e.target.value || undefined }))
                  }
                >
                  <option value="">All kinds</option>
                  <option value="confirmed_failure">Confirmed</option>
                  <option value="ai_potential">AI Potential</option>
                </select>
              </label>
            </div>

            {filtering ? (
              <p style={{ marginTop: '0.75rem' }}>Filtering findings...</p>
            ) : (
              <ul
                data-testid="security-findings-list"
                style={{ marginTop: '1rem', listStyle: 'none', padding: 0, display: 'grid', gap: '0.6rem' }}
              >
                {displayedFindings.length === 0 ? (
                  <li data-testid="security-findings-empty">No findings match the active filters.</li>
                ) : (
                  displayedFindings.map((f) => (
                    <li
                      key={f.id}
                      className={findingItemClassName(f.kind)}
                      data-finding-kind={f.kind}
                      data-confidence={f.confidence}
                      data-testid={`security-finding-${f.id}`}
                    >
                      <div
                        style={{
                          display: 'flex',
                          gap: 'var(--space-1-5)',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          marginBottom: 'var(--space-1)',
                        }}
                      >
                        <FindingKindBadge
                          kind={f.kind}
                          variant="short"
                          testId={`security-finding-kind-${f.id}`}
                        />
                        <span className={severityPill(f.severity)}>{f.severity}</span>
                        <FindingConfidenceBadge
                          confidence={f.confidence}
                          testId={`security-finding-confidence-${f.id}`}
                        />
                      </div>
                      <strong>{f.title}</strong> [{f.scanner} / {f.category}]
                      {f.cveId ? <span> ({f.cveId})</span> : null}
                      <div className="feature-card-body" style={{ marginTop: 'var(--space-1)' }}>
                        {f.filePath}
                        {f.lineStart ? `:${f.lineStart}` : ''} — {f.remediation}
                      </div>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
