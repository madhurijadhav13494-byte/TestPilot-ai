import type { DashboardFilters } from './filters';

export interface DashboardRepositoryOption {
  id: string;
  fullName: string;
}

export interface DashboardTrendPoint {
  date: string;
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  passRatePercent: number;
}

export interface DashboardPrStatusItem {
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
}

export interface DashboardRecentRunItem {
  id: string;
  repositoryId: string;
  branch: string;
  commitSha: string | null;
  framework: string;
  status: string;
  durationMs: number;
  createdAt: string;
}

export interface DashboardModuleBreakdown {
  category: string;
  count: number;
  severityHighPlus: number;
}

export interface DashboardAggregateResponse {
  organizationId: string;
  filters: DashboardFilters;
  repositories: DashboardRepositoryOption[];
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
    byCategory: DashboardModuleBreakdown[];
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
  trends: DashboardTrendPoint[];
  latestPrStatus: DashboardPrStatusItem | null;
  recentPrStatuses: DashboardPrStatusItem[];
  recentExecutions: DashboardRecentRunItem[];
  hasData: boolean;
  generatedAt: string;
}
