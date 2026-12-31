export type PerformanceTool = 'k6' | 'locust';

export interface PerformanceLimits {
  virtualUsers: number;
  spawnRate: number;
  durationSeconds: number;
  timeoutSeconds: number;
  maxMemoryMb: number;
  maxCpus: number;
  maxRequestsPerSecond: number;
}

export interface PerformanceMetricsSnapshot {
  responseTime: {
    minMs: number;
    avgMs: number;
    p50Ms: number;
    p90Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
  };
  load: {
    totalRequests: number;
    failedRequests: number;
    durationSeconds: number;
    concurrency: number;
    peakConcurrency: number;
    throughputRps: number;
    errorRatePercent: number;
  };
  resourceUsage: {
    cpuPercent: number;
    memoryMb: number;
    peakMemoryMb: number;
    networkInKb: number;
    networkOutKb: number;
  };
  samplesCount: number;
  measuredAt: string;
}

export interface PerformanceRunResponse {
  id: string;
  runId: string;
  repositoryId: string;
  baselineRunId: string | null;
  tool: PerformanceTool;
  scenarioName: string;
  targetUrl: string | null;
  branch: string;
  status: string;
  environment: string;
  limits: PerformanceLimits;
  command: string[];
  metrics: PerformanceMetricsSnapshot;
  comparison: {
    baselineRunId: string;
    hasRegression: boolean;
    verdict: 'improved' | 'stable' | 'regressed';
    findings: string[];
  } | null;
  report: {
    status: 'passed' | 'warning' | 'failed';
    headline: string;
    breaches: string[];
    recommendations: string[];
  };
  createdAt: string;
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

export async function runPerformanceTest(
  repositoryId: string,
  input: {
    tool: PerformanceTool;
    scenarioName: string;
    targetUrl?: string;
    branch?: string;
    limits?: Partial<PerformanceLimits>;
    metrics?: {
      responseTimesMs?: number[];
      totalRequests?: number;
      failedRequests?: number;
      durationSeconds?: number;
      cpuPercent?: number;
      memoryMb?: number;
    };
  },
): Promise<PerformanceRunResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/performance-tests`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to run performance test.');
  return (await res.json()) as PerformanceRunResponse;
}

export async function listPerformanceRuns(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<PerformanceRunResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/performance-tests`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to load performance runs.');
  const data = (await res.json()) as { runs?: PerformanceRunResponse[] };
  return Array.isArray(data.runs) ? data.runs : [];
}
