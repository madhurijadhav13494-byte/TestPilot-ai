import type { EnabledSecurityScanner } from './adapters';
import type {
  SecurityCheckAreaKey,
  SecurityFinding,
  SecurityFindingCategory,
  SecuritySeverity,
} from './findings';
import type {
  SecurityEnvironment,
  SecurityExecutionPolicyDecision,
} from './policy';

export type SecurityScanStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'blocked'
  | 'failed';

export interface SecurityScannerResult {
  scanner: EnabledSecurityScanner;
  status: 'completed' | 'blocked' | 'skipped';
  command: string[];
  description: string;
  categoriesCovered: SecurityFindingCategory[];
  findingsCount: number;
}

export interface SecurityCheckCoverageItem {
  key: SecurityCheckAreaKey;
  label: string;
  checked: boolean;
  scanners: EnabledSecurityScanner[];
  findingsCount: number;
  confirmedCount: number;
  aiPotentialCount: number;
}

export interface SecurityScanSummary {
  totalFindings: number;
  confirmedCount: number;
  aiPotentialCount: number;
  bySeverity: Record<SecuritySeverity, number>;
  byCategory: Partial<Record<SecurityFindingCategory, number>>;
  byScanner: Record<string, number>;
  riskScore: number;
}

export interface SecurityReport {
  scanId: string;
  status: SecurityScanStatus;
  headline: string;
  environment: SecurityEnvironment;
  safeMode: SecurityExecutionPolicyDecision['safeMode'];
  destructiveTestingBlocked: boolean;
  nonDestructiveGuaranteed?: boolean;
  summary: SecurityScanSummary;
  scannerResults: SecurityScannerResult[];
  checkCoverage: SecurityCheckCoverageItem[];
  topRecommendations: string[];
  generatedAt: string;
}

export interface SecurityScanResponse {
  id: string;
  scanId: string;
  organizationId: string;
  repositoryId: string;
  triggeredBy: string | null;
  environment: SecurityEnvironment;
  targetUrl: string | null;
  branch: string;
  commitSha: string | null;
  status: SecurityScanStatus;
  scanners: EnabledSecurityScanner[];
  policy: SecurityExecutionPolicyDecision;
  summary: SecurityScanSummary;
  scannerResults: SecurityScannerResult[];
  checkCoverage: SecurityCheckCoverageItem[];
  report: SecurityReport;
  findings: SecurityFinding[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityScanListResponse {
  repositoryId: string;
  scans: SecurityScanResponse[];
}

export interface SecurityFindingsResponse {
  scanId: string;
  totalFindings: number;
  filteredCount: number;
  filters: {
    severity?: SecuritySeverity;
    category?: SecurityFindingCategory;
    scanner?: string;
    kind?: SecurityFinding['kind'];
  };
  findings: SecurityFinding[];
}
