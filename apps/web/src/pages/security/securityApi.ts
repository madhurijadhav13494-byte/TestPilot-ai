export type SecurityEnvironment = 'local' | 'dev' | 'staging' | 'ci' | 'production';
export type EnabledSecurityScanner = 'semgrep' | 'gitleaks' | 'osv-scanner' | 'trivy';

export interface SecurityScannerResult {
  scanner: EnabledSecurityScanner;
  status: 'completed' | 'blocked' | 'skipped';
  command: string[];
  description: string;
  categoriesCovered: string[];
  findingsCount: number;
}

export interface SecurityCheckCoverageItem {
  key: string;
  label: string;
  checked: boolean;
  scanners: EnabledSecurityScanner[];
  findingsCount: number;
  confirmedCount: number;
  aiPotentialCount: number;
}

export interface SecurityFinding {
  id: string;
  scanner: string;
  category: string;
  kind: 'confirmed_failure' | 'ai_potential';
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  title: string;
  description: string;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  reproduction: string;
  evidence: string[];
  remediation: string;
  confidence: number;
  ruleId: string | null;
  cveId: string | null;
}

export interface SecurityScanResponse {
  id: string;
  scanId: string;
  repositoryId: string;
  environment: SecurityEnvironment;
  targetUrl: string | null;
  branch?: string;
  status: string;
  scanners: EnabledSecurityScanner[];
  policy: {
    allowed: boolean;
    safeMode: string;
    destructiveTestingBlocked: boolean;
    nonDestructiveGuaranteed?: boolean;
    reasons: string[];
  };
  summary: {
    totalFindings: number;
    confirmedCount: number;
    aiPotentialCount: number;
    bySeverity: Record<string, number>;
    byCategory?: Record<string, number>;
    byScanner?: Record<string, number>;
    riskScore: number;
  };
  scannerResults?: SecurityScannerResult[];
  checkCoverage?: SecurityCheckCoverageItem[];
  report: {
    scanId: string;
    status: string;
    headline: string;
    safeMode?: string;
    destructiveTestingBlocked?: boolean;
    nonDestructiveGuaranteed?: boolean;
    scannerResults?: SecurityScannerResult[];
    checkCoverage?: SecurityCheckCoverageItem[];
    topRecommendations: string[];
  };
  findings: SecurityFinding[];
  createdAt: string;
}

export interface SecurityFindingsFilter {
  severity?: string;
  category?: string;
  scanner?: string;
  kind?: string;
}

export interface SecurityFindingsResponse {
  scanId: string;
  totalFindings: number;
  filteredCount: number;
  filters: SecurityFindingsFilter;
  findings: SecurityFinding[];
}

async function parseError(res: Response, fallback: string): Promise<Error> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const message = Array.isArray(body.message)
      ? (body.message[0] ?? fallback)
      : typeof body.message === 'string' && body.message.trim().length > 0
        ? body.message
        : fallback;
    return new Error(message);
  } catch {
    return new Error(fallback);
  }
}

export async function runSecurityScan(
  repositoryId: string,
  input: {
    environment: SecurityEnvironment;
    targetUrl?: string;
    branch?: string;
    authorized?: boolean;
    destructiveTestingRequested?: boolean;
    allowedHosts?: string[];
    scanners?: EnabledSecurityScanner[];
    sourceFiles?: Array<{ path: string; content: string }>;
    dependencies?: Array<{ name: string; version: string; filePath?: string }>;
    containers?: Array<{ image: string; filePath?: string }>;
  },
): Promise<SecurityScanResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/security-scans`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to run security scan.');
  return (await res.json()) as SecurityScanResponse;
}

export async function listSecurityScans(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<SecurityScanResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/security-scans`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to load security scans.');
  const data = (await res.json()) as { scans?: SecurityScanResponse[] };
  return Array.isArray(data.scans) ? data.scans : [];
}

export async function getSecurityScanFindings(
  scanId: string,
  filters: SecurityFindingsFilter = {},
  signal?: AbortSignal,
): Promise<SecurityFindingsResponse> {
  const params = new URLSearchParams();
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.category) params.set('category', filters.category);
  if (filters.scanner) params.set('scanner', filters.scanner);
  if (filters.kind) params.set('kind', filters.kind);
  const query = params.toString();
  const res = await fetch(
    `/api/v1/security-scans/${encodeURIComponent(scanId)}/findings${query ? `?${query}` : ''}`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to filter security findings.');
  return (await res.json()) as SecurityFindingsResponse;
}
