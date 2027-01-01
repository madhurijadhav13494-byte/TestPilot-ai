import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SecurityPage } from './SecurityPage';

const mockUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

const scanPayload = {
  id: 'scan-1',
  scanId: 'scan-1',
  repositoryId: 'repo-1',
  environment: 'staging',
  targetUrl: null,
  status: 'completed',
  scanners: ['semgrep', 'gitleaks', 'osv-scanner', 'trivy'],
  policy: {
    allowed: true,
    safeMode: 'passive_static_only',
    destructiveTestingBlocked: false,
    nonDestructiveGuaranteed: true,
    reasons: ['Execution approved in passive static-only mode.'],
  },
  summary: {
    totalFindings: 3,
    confirmedCount: 2,
    aiPotentialCount: 1,
    bySeverity: { critical: 1, high: 1, medium: 1 },
    riskScore: 45,
  },
  scannerResults: [
    {
      scanner: 'semgrep',
      status: 'completed',
      command: ['semgrep', '--config', 'auto', '--json', '.'],
      description: 'SAST',
      categoriesCovered: ['sql_injection', 'xss', 'auth', 'insecure_config', 'other'],
      findingsCount: 1,
    },
    {
      scanner: 'osv-scanner',
      status: 'completed',
      command: ['osv-scanner', '--format', 'json', '-r', '.'],
      description: 'Dependency CVEs',
      categoriesCovered: ['dependency_vulnerability'],
      findingsCount: 1,
    },
  ],
  checkCoverage: [
    {
      key: 'sql_injection',
      label: 'SQL injection risks',
      checked: true,
      scanners: ['semgrep'],
      findingsCount: 1,
      confirmedCount: 1,
      aiPotentialCount: 0,
    },
    {
      key: 'dependency_vulnerabilities',
      label: 'Dependency vulnerabilities',
      checked: true,
      scanners: ['osv-scanner'],
      findingsCount: 1,
      confirmedCount: 1,
      aiPotentialCount: 0,
    },
  ],
  report: {
    scanId: 'scan-1',
    status: 'completed',
    headline: 'Detected 2 finding(s)',
    topRecommendations: ['Use parameterized queries.'],
  },
  findings: [
    {
      id: 'f-1',
      scanner: 'semgrep',
      category: 'sql_injection',
      kind: 'confirmed_failure',
      severity: 'critical',
      title: 'Potential SQL injection',
      description: 'Dynamic SQL string.',
      filePath: 'src/sample.controller.ts',
      lineStart: 1,
      lineEnd: 1,
      reproduction: 'Inspect line 1.',
      evidence: ['SELECT * FROM items WHERE id = ${id}'],
      remediation: 'Use parameterized queries.',
      confidence: 0.9,
      ruleId: 'semgrep-sql-injection-concat',
      cveId: null,
    },
    {
      id: 'f-2',
      scanner: 'osv-scanner',
      category: 'dependency_vulnerability',
      kind: 'confirmed_failure',
      severity: 'high',
      title: 'Prototype pollution in lodash',
      description: 'Known CVE.',
      filePath: 'package.json',
      lineStart: null,
      lineEnd: null,
      reproduction: 'Run osv-scanner.',
      evidence: ['lodash@4.17.15 (CVE-2021-23337)'],
      remediation: 'Upgrade lodash to >= 4.17.21.',
      confidence: 0.94,
      ruleId: 'CVE-2021-23337',
      cveId: 'CVE-2021-23337',
    },
    {
      id: 'f-3',
      scanner: 'semgrep',
      category: 'insecure_config',
      kind: 'ai_potential',
      severity: 'medium',
      title: 'Overly permissive CORS configuration',
      description: 'Heuristic review suggests wildcard CORS origin.',
      filePath: 'src/main.ts',
      lineStart: 10,
      lineEnd: 10,
      reproduction: 'Inspect src/main.ts:10.',
      evidence: ['origin: "*"'],
      remediation: 'Restrict CORS origins to an allowlist.',
      confidence: 0.72,
      ruleId: 'semgrep-cors-wildcard',
      cveId: null,
    },
  ],
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('SecurityPage (T118)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unauthenticated state', () => {
    render(
      <SecurityPage
        currentUser={null}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(screen.getByTestId('module-page-security')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Security' })).toBeInTheDocument();
  });

  it('runs a scan, displays policy/scanners/coverage cards, and filters findings via backend API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/repositories/repo-1/security-scans') && init?.method === 'POST') {
        return new Response(JSON.stringify(scanPayload), { status: 201 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/security-scans')) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', scans: [] }), { status: 200 });
      }
      if (url.includes('/api/v1/security-scans/scan-1/findings?scanner=osv-scanner')) {
        return new Response(
          JSON.stringify({
            scanId: 'scan-1',
            totalFindings: 2,
            filteredCount: 1,
            filters: { scanner: 'osv-scanner' },
            findings: [scanPayload.findings[1]],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <SecurityPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('run-security-scan-button')).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId('run-security-scan-button'));

    await waitFor(() => {
      expect(screen.getByTestId('security-policy-card')).toBeInTheDocument();
      expect(screen.getByTestId('security-scanners-card')).toBeInTheDocument();
      expect(screen.getByTestId('security-check-coverage-card')).toBeInTheDocument();
      expect(screen.getByTestId('security-report-card')).toBeInTheDocument();
      expect(screen.getByTestId('security-finding-f-1')).toHaveTextContent('Confirmed');
      expect(screen.getByTestId('security-finding-f-1')).toHaveClass('finding-item--confirmed');
      expect(screen.getByTestId('security-finding-kind-f-1')).toHaveClass('finding-badge--confirmed');
      expect(screen.getByTestId('security-finding-confidence-f-1')).toHaveTextContent('Confidence: 90% (high)');
      expect(screen.getByTestId('security-finding-f-2')).toHaveTextContent('CVE-2021-23337');
      expect(screen.getByTestId('security-finding-f-3')).toHaveClass('finding-item--ai');
      expect(screen.getByTestId('security-finding-kind-f-3')).toHaveAttribute('data-finding-kind', 'ai_potential');
      expect(screen.getByTestId('security-finding-kind-f-3')).toHaveClass('finding-badge--ai');
      expect(screen.getByTestId('security-finding-confidence-f-3')).toHaveTextContent('Confidence: 72% (medium)');
    });

    fireEvent.change(screen.getByTestId('security-filter-scanner'), {
      target: { value: 'osv-scanner' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('security-finding-f-2')).toBeInTheDocument();
      expect(screen.queryByTestId('security-finding-f-1')).not.toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/security-scans/scan-1/findings?scanner=osv-scanner',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('keeps a newly created scan visible if the initial listSecurityScans response resolves later', async () => {
    let resolveInitialList!: (response: Response) => void;
    const initialListPromise = new Promise<Response>((resolve) => {
      resolveInitialList = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(
          JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/repositories/repo-1/security-scans') && init?.method === 'POST') {
        return new Response(JSON.stringify(scanPayload), { status: 201 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/security-scans')) {
        return initialListPromise;
      }
      return new Response('{}', { status: 404 });
    });

    render(
      <SecurityPage
        currentUser={mockUser}
        sessionLoading={false}
        onNavigateLogin={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('run-security-scan-button')).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId('run-security-scan-button'));

    await waitFor(() => {
      expect(screen.getByTestId('security-policy-card')).toBeInTheDocument();
    });

    resolveInitialList(
      new Response(JSON.stringify({ repositoryId: 'repo-1', scans: [] }), { status: 200 }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('security-policy-card')).toBeInTheDocument();
      expect(screen.getByTestId('security-finding-f-1')).toBeInTheDocument();
    });
  });
});
