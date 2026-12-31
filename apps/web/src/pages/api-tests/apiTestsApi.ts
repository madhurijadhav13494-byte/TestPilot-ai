export interface ApiCheckResult {
  category: string;
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  message: string;
}

export interface EndpointValidationResult {
  method: string;
  path: string;
  status: 'passed' | 'failed';
  expectedStatus: number;
  actualStatus: number;
  durationMs: number;
  checks: ApiCheckResult[];
  passedCount: number;
  failedCount: number;
}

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
  category: string;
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
  sourceType: string;
  baseUrl: string | null;
  status: string;
  slaThresholdMs: number;
  endpoints: Array<{ method: string; path: string; summary?: string; requiresAuth: boolean }>;
  results: EndpointValidationResult[];
  report: ApiTestReport;
  summary: ApiTestRunSummary;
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

export async function listApiTestRuns(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<ApiTestRunResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/api-tests`,
    { credentials: 'include', signal },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load API test runs.');
  }
  const data = (await res.json()) as { runs: ApiTestRunResponse[] };
  return Array.isArray(data.runs) ? data.runs : [];
}

export async function runApiTests(
  repositoryId: string,
  input: {
    openApiSpec?: string;
    slaThresholdMs?: number;
    includeAuthTests?: boolean;
    includeInvalidInputTests?: boolean;
  },
): Promise<ApiTestRunResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/api-tests`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to run API tests.');
  }
  return (await res.json()) as ApiTestRunResponse;
}

export async function getApiTestRun(
  runId: string,
  signal?: AbortSignal,
): Promise<ApiTestRunResponse> {
  const res = await fetch(`/api/v1/api-test-runs/${encodeURIComponent(runId)}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load API test run.');
  }
  return (await res.json()) as ApiTestRunResponse;
}
