export interface DashboardFilters {
  repositoryId?: string;
  branch?: string;
  commit?: string;
  category?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
}

export interface DashboardAggregateResponse {
  organizationId: string;
  filters: DashboardFilters;
  repositories: Array<{ id: string; fullName: string }>;
  totals: {
    repositoriesCount: number;
    executionsCount: number;
    testsTotal: number;
    testsPassed: number;
    testsFailed: number;
    testsSkipped: number;
    passRatePercent: number;
    avgDurationMs: number;
    totalDurationMs: number;
  };
  coverage: {
    latestLinePercent: number | null;
    latestBranchPercent: number | null;
    latestFunctionPercent: number | null;
    reportsCount: number;
  };
  issues: {
    total: number;
    openCount: number;
    resolvedCount: number;
    newIssuesCount: number;
    confirmedCount: number;
    aiPotentialCount: number;
    bySeverity: Record<'critical' | 'high' | 'medium' | 'low' | 'info', number>;
    byCategory: Array<{ category: string; count: number; severityHighPlus: number }>;
  };
  performance: {
    runsCount: number;
    avgP95LatencyMs: number | null;
    avgThroughputRps: number | null;
    regressionsDetected: number;
  };
  security: {
    scansCount: number;
    findingsCount: number;
    blockedScansCount: number;
    criticalFindingsCount: number;
    latestRiskScore: number | null;
  };
  trends: Array<{
    date: string;
    totalRuns: number;
    passedRuns: number;
    failedRuns: number;
    passRatePercent: number;
  }>;
  latestPrStatus: {
    id: string;
    repositoryId: string;
    prNumber: number;
    branch: string | null;
    headSha: string;
    checkName: string;
    conclusion: string;
    testsPassed: number;
    testsFailed: number;
    testsSkipped: number;
    coveragePercent: number | null;
    completedAt: string;
  } | null;
  recentPrStatuses: Array<{
    id: string;
    repositoryId: string;
    prNumber: number;
    branch: string | null;
    headSha: string;
    checkName: string;
    conclusion: string;
    testsPassed: number;
    testsFailed: number;
    testsSkipped: number;
    coveragePercent: number | null;
    completedAt: string;
  }>;
  recentExecutions: Array<{
    id: string;
    repositoryId: string;
    branch: string;
    commitSha: string | null;
    framework: string;
    status: string;
    durationMs: number;
    createdAt: string;
  }>;
  hasData: boolean;
  generatedAt: string;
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

export async function fetchDashboardAggregate(
  orgId: string,
  filters: DashboardFilters = {},
  signal?: AbortSignal,
): Promise<DashboardAggregateResponse> {
  const params = new URLSearchParams();
  if (filters.repositoryId) params.set('repositoryId', filters.repositoryId);
  if (filters.branch) params.set('branch', filters.branch);
  if (filters.commit) params.set('commit', filters.commit);
  if (filters.category) params.set('category', filters.category);
  if (filters.status) params.set('status', filters.status);
  if (filters.fromDate) params.set('fromDate', filters.fromDate);
  if (filters.toDate) params.set('toDate', filters.toDate);
  const qs = params.toString();
  const res = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/dashboard${qs ? `?${qs}` : ''}`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to load dashboard metrics.');
  return (await res.json()) as DashboardAggregateResponse;
}
