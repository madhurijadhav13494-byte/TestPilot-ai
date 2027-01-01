import type { DashboardFilters } from './filters';

export interface DashboardRepositoryOption {
  id: string;
  fullName: string;
}

export interface DashboardFilterOptions {
  branches: string[];
  commits: string[];
  categories: string[];
  statuses: string[];
}

export interface DashboardRepositoryItem {
  id: string;
  fullName: string;
  defaultBranch: string;
  selectedBranches: string[];
  syncStatus: string;
  lastSyncedAt: string | null;
  executionsCount: number;
  openIssuesCount: number;
}

export interface DashboardTrendPoint {
  date: string;
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  passRatePercent: number;
}

export type DashboardTrendDirection =
  | 'improving'
  | 'declining'
  | 'stable'
  | 'insufficient_data';

export interface DashboardRepositoryTrendItem {
  repositoryId: string;
  fullName: string;
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  testsPassed: number;
  testsFailed: number;
  testsSkipped: number;
  passRatePercent: number;
  avgDurationMs: number;
  latestCoveragePercent: number | null;
  openIssuesCount: number;
  resolvedIssuesCount: number;
  trendDirection: DashboardTrendDirection;
  latestPrNumber: number | null;
  latestPrConclusion: string | null;
  points: DashboardTrendPoint[];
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
  language?: string;
  status: string;
  durationMs: number;
  testsPassed?: number;
  testsFailed?: number;
  testsSkipped?: number;
  createdAt: string;
}

export interface DashboardGeneratedTestItem {
  id: string;
  generationId: string;
  repositoryId: string;
  category: string;
  title: string;
  filePath: string;
  framework: string;
  language: string;
  status: string;
  validationStatus: string;
  createdAt: string;
}

export interface DashboardGeneratedTestsSummary {
  runsCount: number;
  totalCount: number;
  approvedCount: number;
  validCount: number;
  items: DashboardGeneratedTestItem[];
}

export interface DashboardFailedTestItem {
  id: string;
  executionId: string;
  repositoryId: string;
  branch: string;
  commitSha: string | null;
  testName: string;
  file: string;
  errorMessage: string;
  durationMs: number;
  createdAt: string;
}

export interface DashboardIssueItem {
  id: string;
  repositoryId: string;
  executionId: string | null;
  title: string;
  category: string;
  kind: string;
  severity: string;
  status: string;
  filePath: string;
  createdAt: string;
}

export interface DashboardRegressionItem {
  id: string;
  repositoryId: string;
  mode: string;
  baseRef: string;
  headRef: string;
  selectedCount: number;
  fullSuiteCount: number;
  rationale: string;
  createdAt: string;
}

export interface DashboardRegressionSummary {
  runsCount: number;
  smartRunsCount: number;
  fullRunsCount: number;
  items: DashboardRegressionItem[];
}

export interface DashboardCoverageReportItem {
  id: string;
  repositoryId: string;
  executionId: string;
  adapter: string;
  branch: string;
  commitSha: string | null;
  linePercent: number | null;
  branchPercent: number | null;
  functionPercent: number | null;
  createdAt: string;
}

export interface DashboardPerformanceRunItem {
  id: string;
  repositoryId: string;
  tool: string;
  scenarioName: string;
  branch: string;
  commitSha: string | null;
  status: string;
  p95LatencyMs: number | null;
  throughputRps: number | null;
  errorRatePercent: number | null;
  hasRegression: boolean;
  createdAt: string;
}

export interface DashboardSecurityFindingItem {
  id: string;
  scanId: string;
  repositoryId: string;
  scanner: string;
  category: string;
  severity: string;
  title: string;
  filePath: string;
  cveId: string | null;
  createdAt: string;
}

export interface DashboardTestHistoryItem {
  id: string;
  executionId: string;
  repositoryId: string;
  eventType: string;
  status: string;
  actorType: string;
  actorId: string | null;
  message: string;
  createdAt: string;
}

export interface DashboardTeamActivityItem {
  id: string;
  type: 'member_joined' | 'invitation' | 'repository_event';
  title: string;
  actor: string;
  detail: string;
  repositoryId?: string | null;
  timestamp: string;
}

export interface DashboardModuleBreakdown {
  category: string;
  count: number;
  severityHighPlus: number;
}

export type DashboardSectionKey =
  | 'overview'
  | 'repositories'
  | 'executions'
  | 'generatedTests'
  | 'failedTests'
  | 'bugReports'
  | 'regressionAnalysis'
  | 'coverage'
  | 'performanceReports'
  | 'securityFindings'
  | 'testHistory'
  | 'teamActivity';

export interface DashboardSectionMeta {
  hasData: boolean;
  count: number;
}

export interface DashboardAggregateResponse {
  organizationId: string;
  filters: DashboardFilters;
  filterOptions: DashboardFilterOptions;
  repositories: DashboardRepositoryOption[];
  repositoryItems: DashboardRepositoryItem[];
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
  generatedTests: DashboardGeneratedTestsSummary;
  failedTests: DashboardFailedTestItem[];
  coverage: {
    latestLinePercent: number | null;
    latestBranchPercent: number | null;
    latestFunctionPercent: number | null;
    reportsCount: number;
    recentReports: DashboardCoverageReportItem[];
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
    recentIssues: DashboardIssueItem[];
  };
  regression: DashboardRegressionSummary;
  performance: {
    runsCount: number;
    avgP95LatencyMs: number | null;
    avgThroughputRps: number | null;
    regressionsDetected: number;
    recentRuns: DashboardPerformanceRunItem[];
  };
  security: {
    scansCount: number;
    findingsCount: number;
    blockedScansCount: number;
    criticalFindingsCount: number;
    latestRiskScore: number | null;
    recentFindings: DashboardSecurityFindingItem[];
  };
  testHistory: DashboardTestHistoryItem[];
  teamActivity: DashboardTeamActivityItem[];
  trends: DashboardTrendPoint[];
  repositoryTrends: DashboardRepositoryTrendItem[];
  latestPrStatus: DashboardPrStatusItem | null;
  recentPrStatuses: DashboardPrStatusItem[];
  recentExecutions: DashboardRecentRunItem[];
  sections: Record<DashboardSectionKey, DashboardSectionMeta>;
  hasData: boolean;
  generatedAt: string;
}
