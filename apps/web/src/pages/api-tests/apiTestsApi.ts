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

export type ApiProtocol = 'rest' | 'graphql';

export interface ApiProtocolCapability {
  protocol: ApiProtocol;
  status: 'implemented' | 'future_enhancement';
  supported: boolean;
  message: string;
  features: string[];
}

export interface ApiTestingCapabilitiesResponse {
  protocols: {
    rest: ApiProtocolCapability;
    graphql: ApiProtocolCapability;
  };
  validationCategories: string[];
}

export interface DiscoveredApiEndpoint {
  method: string;
  path: string;
  operationId?: string;
  summary?: string;
  source?: string;
  requiresAuth: boolean;
  authSchemes?: string[];
  responses?: Array<{ statusCode: number; description?: string; contentType?: string }>;
}

export interface DiscoverEndpointsResponse {
  repositoryId: string;
  sourceType: string;
  protocol: 'rest';
  title: string | null;
  baseUrl: string | null;
  securitySchemes: string[];
  endpoints: DiscoveredApiEndpoint[];
  total: number;
  roadmap: {
    graphql: ApiProtocolCapability;
  };
}

export interface ApiTestRunResponse {
  id: string;
  runId: string;
  organizationId: string;
  repositoryId: string;
  sourceType: string;
  protocol?: ApiProtocol;
  baseUrl: string | null;
  status: string;
  slaThresholdMs: number;
  endpoints: DiscoveredApiEndpoint[];
  results: EndpointValidationResult[];
  report: ApiTestReport;
  summary: ApiTestRunSummary;
  roadmap?: {
    graphql: ApiProtocolCapability;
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

export async function getApiTestingCapabilities(
  signal?: AbortSignal,
): Promise<ApiTestingCapabilitiesResponse> {
  const res = await fetch('/api/v1/api-tests/capabilities', {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load API testing capabilities.');
  }
  return (await res.json()) as ApiTestingCapabilitiesResponse;
}

export async function discoverApiEndpoints(
  repositoryId: string,
  input: {
    protocol?: ApiProtocol;
    openApiSpec?: string;
    sourceFiles?: Array<{ path: string; content: string }>;
  },
): Promise<DiscoverEndpointsResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/api-tests/discover`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to discover API endpoints.');
  }
  return (await res.json()) as DiscoverEndpointsResponse;
}

export async function runApiTests(
  repositoryId: string,
  input: {
    protocol?: ApiProtocol;
    openApiSpec?: string;
    sourceFiles?: Array<{ path: string; content: string }>;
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
