import type { EnabledSecurityScanner } from './adapters';
import type {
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
  summary: SecurityScanSummary;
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
