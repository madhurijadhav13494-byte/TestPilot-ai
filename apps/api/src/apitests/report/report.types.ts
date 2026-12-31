import type { ApiValidationCategory } from '../validation';

export interface ResponseTimeMetrics {
  minMs: number;
  maxMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  totalDurationMs: number;
  slaThresholdMs: number;
  slaBreaches: number;
  slowestEndpoint: string | null;
}

export interface CategoryBreakdownItem {
  category: ApiValidationCategory;
  total: number;
  passed: number;
  failed: number;
}

export interface ApiTestReport {
  generatedAt: string;
  endpointsTotal: number;
  endpointsPassed: number;
  endpointsFailed: number;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  passRatePercent: number;
  responseTime: ResponseTimeMetrics;
  categoryBreakdown: CategoryBreakdownItem[];
}
