export type IssueSource = 'static' | 'runtime' | 'dependency' | 'combined';
export type IssueKind = 'confirmed_failure' | 'ai_potential';
export type IssueSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type IssueStatus = 'open' | 'acknowledged' | 'resolved' | 'dismissed';

export interface IssueEvidence {
  type: 'stack_trace' | 'assertion' | 'log' | 'code_snippet' | 'dependency_advisory' | 'metric';
  summary: string;
  detail?: string;
  filePath?: string | null;
  line?: number | null;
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
  issues: IssueReport[];
}

export interface IssueFilters {
  severity?: IssueSeverity | '';
  kind?: IssueKind | '';
  file?: string;
  repositoryId?: string;
  executionId?: string;
}

export const ISSUE_SEVERITY_OPTIONS: readonly IssueSeverity[] = [
  'critical',
  'high',
  'medium',
  'low',
  'info',
];

export const ISSUE_KIND_OPTIONS: readonly IssueKind[] = [
  'confirmed_failure',
  'ai_potential',
];

export const ISSUE_STATUS_OPTIONS: readonly IssueStatus[] = [
  'open',
  'acknowledged',
  'resolved',
  'dismissed',
];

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

export async function listIssues(
  filters: IssueFilters = {},
  signal?: AbortSignal,
): Promise<IssueListResponse> {
  const params = new URLSearchParams();
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.file && filters.file.trim()) params.set('file', filters.file.trim());
  if (filters.repositoryId) params.set('repositoryId', filters.repositoryId);
  if (filters.executionId) params.set('executionId', filters.executionId);

  const qs = params.toString();
  const res = await fetch(`/api/v1/issues${qs ? `?${qs}` : ''}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load issues.');
  }
  const data = (await res.json()) as IssueListResponse;
  return {
    total: typeof data.total === 'number' ? data.total : (data.issues?.length ?? 0),
    issues: Array.isArray(data.issues) ? data.issues : [],
  };
}

export async function getIssue(issueId: string, signal?: AbortSignal): Promise<IssueReport> {
  const res = await fetch(`/api/v1/issues/${encodeURIComponent(issueId)}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load issue details.');
  }
  return (await res.json()) as IssueReport;
}

export async function runFailureAnalysis(
  executionId: string,
  payload: {
    sourceFiles?: Array<{ path: string; content: string }>;
    dependencies?: Array<{ name: string; version: string; ecosystem?: string; filePath?: string }>;
    replaceExisting?: boolean;
  } = {},
): Promise<FailureAnalysisResponse> {
  const res = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/failure-analysis`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to run failure analysis.');
  }
  return (await res.json()) as FailureAnalysisResponse;
}

export async function updateIssueStatus(
  issueId: string,
  status: IssueStatus,
): Promise<IssueReport> {
  const res = await fetch(`/api/v1/issues/${encodeURIComponent(issueId)}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to update issue status.');
  }
  return (await res.json()) as IssueReport;
}
