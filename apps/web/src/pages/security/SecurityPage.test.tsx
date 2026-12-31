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

  it('runs a security scan and renders findings with confirmed vs AI potential distinction', async () => {
    const scanPayload = {
      id: 'scan-1',
      scanId: 'scan-1',
      repositoryId: 'repo-1',
      environment: 'staging',
      targetUrl: null,
      status: 'completed',
      scanners: ['semgrep', 'gitleaks', 'osv-scanner', 'trivy'],
      policy: { allowed: true, safeMode: 'passive_static_only', destructiveTestingBlocked: false, reasons: [] },
      summary: { totalFindings: 1, confirmedCount: 1, aiPotentialCount: 0, bySeverity: { critical: 1 }, riskScore: 30 },
      report: { scanId: 'scan-1', status: 'completed', headline: 'Detected 1 finding(s)', topRecommendations: ['Use parameterized queries.'] },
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
      ],
      createdAt: '2026-12-31T10:00:00.000Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/api/v1/orgs')) {
        return new Response(JSON.stringify({ organizations: [{ orgId: 'org-1', name: 'Alpha', role: 'admin' }] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/orgs/org-1/repositories')) {
        return new Response(JSON.stringify({ repositories: [{ id: 'repo-1', fullName: 'alpha/api' }] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/security-scans') && init?.method === 'POST') {
        return new Response(JSON.stringify(scanPayload), { status: 201 });
      }
      if (url.endsWith('/api/v1/repositories/repo-1/security-scans')) {
        return new Response(JSON.stringify({ repositoryId: 'repo-1', scans: [] }), { status: 200 });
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
      expect(screen.getByTestId('security-report-card')).toBeInTheDocument();
      expect(screen.getByTestId('security-finding-f-1')).toHaveTextContent('Confirmed');
    });
  });
});
