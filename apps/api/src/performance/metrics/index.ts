import type { PerformanceLimits } from '../adapters';

export interface ResponseTimeMetrics {
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface LoadMetrics {
  totalRequests: number;
  failedRequests: number;
  durationSeconds: number;
  concurrency: number;
  peakConcurrency: number;
  throughputRps: number;
  errorRatePercent: number;
}

export interface ResourceUsageMetrics {
  cpuPercent: number;
  memoryMb: number;
  peakMemoryMb: number;
  networkInKb: number;
  networkOutKb: number;
}

export interface PerformanceMetricsSnapshot {
  responseTime: ResponseTimeMetrics;
  load: LoadMetrics;
  resourceUsage: ResourceUsageMetrics;
  samplesCount: number;
  measuredAt: string;
}

export interface RawPerformanceInput {
  responseTimesMs?: number[];
  totalRequests?: number;
  failedRequests?: number;
  durationSeconds?: number;
  concurrency?: number;
  peakConcurrency?: number;
  cpuPercent?: number;
  memoryMb?: number;
  peakMemoryMb?: number;
  networkInKb?: number;
  networkOutKb?: number;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round2(sorted[idx] ?? 0);
}

export function computePerformanceMetrics(
  raw: RawPerformanceInput,
  limits: PerformanceLimits,
): PerformanceMetricsSnapshot {
  const validSamples = (raw.responseTimesMs ?? [])
    .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  const durationSeconds = Math.max(
    1,
    typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds)
      ? raw.durationSeconds
      : limits.durationSeconds,
  );
  const concurrency = Math.max(
    1,
    Math.min(
      limits.virtualUsers,
      Math.round(raw.concurrency ?? limits.virtualUsers),
    ),
  );
  const peakConcurrency = Math.max(
    concurrency,
    Math.round(raw.peakConcurrency ?? concurrency),
  );

  const totalRequests = Math.max(
    validSamples.length,
    Math.round(raw.totalRequests ?? (validSamples.length > 0 ? validSamples.length : concurrency * Math.min(durationSeconds, 10))),
  );
  const failedRequests = Math.min(
    totalRequests,
    Math.max(0, Math.round(raw.failedRequests ?? 0)),
  );
  const throughputRps = round2(totalRequests / durationSeconds);
  const errorRatePercent = totalRequests > 0 ? round2((failedRequests / totalRequests) * 100) : 0;

  let responseTime: ResponseTimeMetrics;
  if (validSamples.length > 0) {
    const sum = validSamples.reduce((acc, v) => acc + v, 0);
    responseTime = {
      minMs: round2(validSamples[0]),
      avgMs: round2(sum / validSamples.length),
      p50Ms: percentile(validSamples, 50),
      p90Ms: percentile(validSamples, 90),
      p95Ms: percentile(validSamples, 95),
      p99Ms: percentile(validSamples, 99),
      maxMs: round2(validSamples[validSamples.length - 1]),
    };
  } else {
    responseTime = {
      minMs: 0,
      avgMs: 0,
      p50Ms: 0,
      p90Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      maxMs: 0,
    };
  }

  const cpuPercent = round2(Math.min(100, Math.max(0, raw.cpuPercent ?? 0)));
  const memoryMb = round2(Math.min(limits.maxMemoryMb, Math.max(0, raw.memoryMb ?? 0)));
  const peakMemoryMb = round2(
    Math.min(limits.maxMemoryMb, Math.max(memoryMb, raw.peakMemoryMb ?? memoryMb)),
  );
  const networkInKb = round2(Math.max(0, raw.networkInKb ?? 0));
  const networkOutKb = round2(Math.max(0, raw.networkOutKb ?? 0));

  return {
    responseTime,
    load: {
      totalRequests,
      failedRequests,
      durationSeconds: round2(durationSeconds),
      concurrency,
      peakConcurrency,
      throughputRps,
      errorRatePercent,
    },
    resourceUsage: {
      cpuPercent,
      memoryMb,
      peakMemoryMb,
      networkInKb,
      networkOutKb,
    },
    samplesCount: validSamples.length,
    measuredAt: new Date().toISOString(),
  };
}
