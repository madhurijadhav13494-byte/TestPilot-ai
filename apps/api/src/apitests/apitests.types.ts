import type { DiscoveredApiEndpoint } from './discovery';
import type { ApiTestReport } from './report';
import type { EndpointValidationResult } from './validation';

export type ApiTestRunSourceType = 'openapi' | 'discovery' | 'analysis' | 'manual' | 'mixed';
export type ApiTestRunStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface ApiTestRunSummary {
  endpointsTotal: number;
  endpointsPassed: number;
  endpointsFailed: number;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  passRatePercent: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  slaBreaches: number;
}

export interface ApiTestRunResponse {
  id: string;
  runId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  executionId: string | null;
  triggeredBy: string | null;
  sourceType: ApiTestRunSourceType;
  baseUrl: string | null;
  status: ApiTestRunStatus;
  slaThresholdMs: number;
  endpoints: DiscoveredApiEndpoint[];
  results: EndpointValidationResult[];
  report: ApiTestReport;
  summary: ApiTestRunSummary;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiTestRunListResponse {
  repositoryId: string;
  runs: ApiTestRunResponse[];
}
