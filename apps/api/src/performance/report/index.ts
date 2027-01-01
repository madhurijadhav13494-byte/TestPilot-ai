import type { PerformanceMetricsSnapshot } from '../metrics';

export interface PerformanceThresholds {
  p95LatencyMs: number;
  errorRatePercent: number;
  regressionPercent: number;
}

export const DEFAULT_PERFORMANCE_THRESHOLDS: Readonly<PerformanceThresholds> = {
  p95LatencyMs: 500,
  errorRatePercent: 2,
  regressionPercent: 15,
};

export interface MetricDelta {
  baseline: number;
  current: number;
  delta: number;
  deltaPercent: number;
  regressed: boolean;
}

export interface PerformanceRegressionComparison {
  baselineRunId: string;
  currentRunId?: string;
  hasRegression: boolean;
  p95Latency: MetricDelta;
  avgLatency: MetricDelta;
  throughputRps: MetricDelta;
  errorRatePercent: MetricDelta;
  memoryMb: MetricDelta;
  cpuPercent?: MetricDelta;
  verdict: 'improved' | 'stable' | 'regressed';
  findings: string[];
}

export interface PerformanceReport {
  status: 'passed' | 'warning' | 'failed';
  headline: string;
  thresholds: PerformanceThresholds;
  breaches: string[];
  recommendations: string[];
  comparison: PerformanceRegressionComparison | null;
  generatedAt: string;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function computeDelta(
  baseline: number,
  current: number,
  direction: 'lower_is_better' | 'higher_is_better',
  regressionPercent: number,
): MetricDelta {
  const delta = round2(current - baseline);
  const deltaPercent =
    baseline === 0
      ? current === 0
        ? 0
        : direction === 'lower_is_better'
          ? 100
          : -100
      : round2(((current - baseline) / Math.abs(baseline)) * 100);
  const regressed =
    direction === 'lower_is_better'
      ? deltaPercent > regressionPercent
      : deltaPercent < -regressionPercent;
  return { baseline: round2(baseline), current: round2(current), delta, deltaPercent, regressed };
}

export function comparePerformanceMetrics(
  baselineRunId: string,
  baseline: PerformanceMetricsSnapshot,
  current: PerformanceMetricsSnapshot,
  thresholds: PerformanceThresholds = DEFAULT_PERFORMANCE_THRESHOLDS,
  currentRunId?: string,
): PerformanceRegressionComparison {
  const p95Latency = computeDelta(
    baseline.responseTime.p95Ms,
    current.responseTime.p95Ms,
    'lower_is_better',
    thresholds.regressionPercent,
  );
  const avgLatency = computeDelta(
    baseline.responseTime.avgMs,
    current.responseTime.avgMs,
    'lower_is_better',
    thresholds.regressionPercent,
  );
  const throughputRps = computeDelta(
    baseline.load.throughputRps,
    current.load.throughputRps,
    'higher_is_better',
    thresholds.regressionPercent,
  );
  const errorRatePercent = computeDelta(
    baseline.load.errorRatePercent,
    current.load.errorRatePercent,
    'lower_is_better',
    thresholds.regressionPercent,
  );
  const memoryMb = computeDelta(
    baseline.resourceUsage.memoryMb,
    current.resourceUsage.memoryMb,
    'lower_is_better',
    thresholds.regressionPercent,
  );
  const cpuPercent = computeDelta(
    baseline.resourceUsage.cpuPercent,
    current.resourceUsage.cpuPercent,
    'lower_is_better',
    thresholds.regressionPercent,
  );

  const findings: string[] = [];
  if (p95Latency.regressed) {
    findings.push(
      `p95 latency regressed by ${p95Latency.deltaPercent}% (${p95Latency.baseline}ms -> ${p95Latency.current}ms).`,
    );
  }
  if (avgLatency.regressed) {
    findings.push(
      `Average latency regressed by ${avgLatency.deltaPercent}% (${avgLatency.baseline}ms -> ${avgLatency.current}ms).`,
    );
  }
  if (throughputRps.regressed) {
    findings.push(
      `Throughput dropped by ${Math.abs(throughputRps.deltaPercent)}% (${throughputRps.baseline} -> ${throughputRps.current} req/s).`,
    );
  }
  if (errorRatePercent.regressed) {
    findings.push(
      `Error rate increased from ${errorRatePercent.baseline}% to ${errorRatePercent.current}%.`,
    );
  }
  if (memoryMb.regressed) {
    findings.push(
      `Memory usage increased by ${memoryMb.deltaPercent}% (${memoryMb.baseline}MB -> ${memoryMb.current}MB).`,
    );
  }
  if (cpuPercent.regressed) {
    findings.push(
      `CPU usage increased by ${cpuPercent.deltaPercent}% (${cpuPercent.baseline}% -> ${cpuPercent.current}%).`,
    );
  }

  const hasRegression = findings.length > 0;
  const improved =
    !hasRegression &&
    (p95Latency.deltaPercent < -5 ||
      throughputRps.deltaPercent > 5 ||
      errorRatePercent.delta < 0);

  return {
    baselineRunId,
    ...(currentRunId ? { currentRunId } : {}),
    hasRegression,
    p95Latency,
    avgLatency,
    throughputRps,
    errorRatePercent,
    memoryMb,
    cpuPercent,
    verdict: hasRegression ? 'regressed' : improved ? 'improved' : 'stable',
    findings,
  };
}

export function buildPerformanceReport(
  metrics: PerformanceMetricsSnapshot,
  comparison: PerformanceRegressionComparison | null,
  customThresholds?: Partial<PerformanceThresholds>,
): PerformanceReport {
  const thresholds: PerformanceThresholds = {
    p95LatencyMs: customThresholds?.p95LatencyMs ?? DEFAULT_PERFORMANCE_THRESHOLDS.p95LatencyMs,
    errorRatePercent:
      customThresholds?.errorRatePercent ?? DEFAULT_PERFORMANCE_THRESHOLDS.errorRatePercent,
    regressionPercent:
      customThresholds?.regressionPercent ?? DEFAULT_PERFORMANCE_THRESHOLDS.regressionPercent,
  };

  const breaches: string[] = [];
  const recommendations: string[] = [];

  if (metrics.responseTime.p95Ms > thresholds.p95LatencyMs) {
    breaches.push(
      `p95 latency (${metrics.responseTime.p95Ms}ms) exceeded threshold (${thresholds.p95LatencyMs}ms).`,
    );
    recommendations.push(
      'Profile hot database queries, cache repeated reads, and inspect downstream service latency.',
    );
  }
  if (metrics.load.errorRatePercent > thresholds.errorRatePercent) {
    breaches.push(
      `Error rate (${metrics.load.errorRatePercent}%) exceeded threshold (${thresholds.errorRatePercent}%).`,
    );
    recommendations.push(
      'Check application error logs, connection pool saturation, and rate-limiting settings.',
    );
  }
  if (comparison?.hasRegression) {
    breaches.push(...comparison.findings);
    recommendations.push(
      'Compare recent commits between baseline and current run to isolate the regression.',
    );
  }

  let status: PerformanceReport['status'] = 'passed';
  if (metrics.load.errorRatePercent > thresholds.errorRatePercent) {
    status = 'failed';
  } else if (breaches.length > 0) {
    status = 'warning';
  }

  if (recommendations.length === 0) {
    recommendations.push(
      'All latency, throughput, and error-rate budgets are within configured thresholds.',
    );
  }

  const headline =
    status === 'passed'
      ? `Passed: p95 ${metrics.responseTime.p95Ms}ms, ${metrics.load.throughputRps} req/s, ${metrics.load.errorRatePercent}% errors.`
      : status === 'warning'
        ? `Warning: ${breaches.length} performance threshold or regression warning(s) detected.`
        : `Failed: error rate ${metrics.load.errorRatePercent}% exceeded ${thresholds.errorRatePercent}% limit.`;

  return {
    status,
    headline,
    thresholds,
    breaches,
    recommendations,
    comparison,
    generatedAt: new Date().toISOString(),
  };
}
