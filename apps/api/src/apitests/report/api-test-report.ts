import {
  API_VALIDATION_CATEGORIES,
  type EndpointValidationResult,
} from '../validation';
import type { ApiTestReport, CategoryBreakdownItem, ResponseTimeMetrics } from './report.types';

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function computeResponseTimeMetrics(
  results: readonly EndpointValidationResult[],
  slaThresholdMs = 500,
): ResponseTimeMetrics {
  if (results.length === 0) {
    return {
      minMs: 0,
      maxMs: 0,
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      totalDurationMs: 0,
      slaThresholdMs,
      slaBreaches: 0,
      slowestEndpoint: null,
    };
  }

  const durations = results.map((r) => Math.max(0, r.durationMs));
  const sorted = [...durations].sort((a, b) => a - b);
  const totalDurationMs = durations.reduce((sum, d) => sum + d, 0);

  let slowest = results[0];
  for (const r of results) {
    if (r.durationMs > slowest.durationMs) slowest = r;
  }

  return {
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
    avgMs: Math.round((totalDurationMs / results.length) * 100) / 100,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    totalDurationMs,
    slaThresholdMs,
    slaBreaches: durations.filter((d) => d > slaThresholdMs).length,
    slowestEndpoint: `${slowest.method} ${slowest.path}`,
  };
}

export function buildApiTestReport(
  results: readonly EndpointValidationResult[],
  slaThresholdMs = 500,
): ApiTestReport {
  const endpointsTotal = results.length;
  const endpointsPassed = results.filter((r) => r.status === 'passed').length;
  const endpointsFailed = endpointsTotal - endpointsPassed;

  let checksTotal = 0;
  let checksPassed = 0;
  let checksFailed = 0;

  const breakdownMap = new Map<string, CategoryBreakdownItem>(
    API_VALIDATION_CATEGORIES.map((category) => [
      category,
      { category, total: 0, passed: 0, failed: 0 },
    ]),
  );

  for (const epResult of results) {
    for (const check of epResult.checks) {
      checksTotal += 1;
      if (check.passed) checksPassed += 1;
      else checksFailed += 1;
      const bucket = breakdownMap.get(check.category);
      if (bucket) {
        bucket.total += 1;
        if (check.passed) bucket.passed += 1;
        else bucket.failed += 1;
      }
    }
  }

  const passRatePercent =
    checksTotal === 0 ? 100 : Math.round((checksPassed / checksTotal) * 10000) / 100;

  return {
    generatedAt: new Date().toISOString(),
    endpointsTotal,
    endpointsPassed,
    endpointsFailed,
    checksTotal,
    checksPassed,
    checksFailed,
    passRatePercent,
    responseTime: computeResponseTimeMetrics(results, slaThresholdMs),
    categoryBreakdown: Array.from(breakdownMap.values()),
  };
}
