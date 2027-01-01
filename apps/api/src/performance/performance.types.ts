import type { PerformanceLimits, PerformanceTool } from './adapters';
import type { PerformanceMetricsSnapshot } from './metrics';
import type { PerformanceRegressionComparison, PerformanceReport } from './report';

export type PerformanceRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled';

export interface PerformanceRunResponse {
  id: string;
  runId: string;
  organizationId: string;
  repositoryId: string;
  triggeredBy: string | null;
  baselineRunId: string | null;
  tool: PerformanceTool;
  scenarioName: string;
  targetUrl: string | null;
  branch: string;
  commitSha: string | null;
  status: PerformanceRunStatus;
  environment: string;
  limits: PerformanceLimits;
  command: string[];
  metrics: PerformanceMetricsSnapshot;
  comparison: PerformanceRegressionComparison | null;
  report: PerformanceReport;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PerformanceRunListResponse {
  repositoryId: string;
  runs: PerformanceRunResponse[];
}

export interface PerformanceComparisonReportResponse {
  repositoryId: string;
  baselineRun: PerformanceRunResponse;
  candidateRun: PerformanceRunResponse;
  comparison: PerformanceRegressionComparison;
  report: PerformanceReport;
}
