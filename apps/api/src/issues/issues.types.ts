export const ISSUE_SOURCES = ['static', 'runtime', 'dependency', 'combined'] as const;
export type IssueSource = (typeof ISSUE_SOURCES)[number];

export const ISSUE_KINDS = ['confirmed_failure', 'ai_potential'] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

export const ISSUE_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

export const ISSUE_STATUSES = ['open', 'acknowledged', 'resolved', 'dismissed'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export interface IssueEvidence {
  type: 'stack_trace' | 'assertion' | 'log' | 'code_snippet' | 'dependency_advisory' | 'metric';
  summary: string;
  detail?: string;
  filePath?: string | null;
  line?: number | null;
}

export interface RawIssueFinding {
  title: string;
  description: string;
  source: IssueSource;
  category: string;
  suggestedSeverity: IssueSeverity;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  reproduction: string;
  evidence: IssueEvidence[];
  remediation: string;
  baseConfidence: number;
  hasRuntimeFailure?: boolean;
  hasKnownVulnerability?: boolean;
  metadata?: Record<string, unknown>;
}

export interface IssueReport {
  id: string;
  organizationId: string;
  repositoryId: string;
  executionId: string | null;
  title: string;
  description: string;
  source: IssueSource;
  category: string;
  kind: IssueKind;
  severity: IssueSeverity;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  reproduction: string;
  evidence: IssueEvidence[];
  remediation: string;
  confidence: number;
  status: IssueStatus;
  classificationRationale: string;
  metadata: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FailureAnalysisSummary {
  total: number;
  confirmedFailures: number;
  aiPotentialIssues: number;
  bySeverity: Record<IssueSeverity, number>;
  bySource: Record<IssueSource, number>;
}

export interface FailureAnalysisResponse {
  executionId: string;
  repositoryId: string;
  organizationId: string;
  analyzedAt: string;
  summary: FailureAnalysisSummary;
  issues: IssueReport[];
}

export interface IssueListResponse {
  total: number;
  filters: {
    severity?: IssueSeverity;
    kind?: IssueKind;
    file?: string;
    source?: IssueSource;
    status?: IssueStatus;
    repositoryId?: string;
    executionId?: string;
  };
  issues: IssueReport[];
}

export interface SourceFileInput {
  path: string;
  content: string;
}

export interface DependencyInput {
  name: string;
  version: string;
  ecosystem?: string;
  filePath?: string;
}
