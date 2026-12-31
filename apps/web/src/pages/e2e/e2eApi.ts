export type BrowserEngine = 'chromium' | 'firefox' | 'webkit';
export type ViewportPreset = 'desktop' | 'tablet' | 'mobile';

export interface E2EScenario {
  id: string;
  title: string;
  category: string;
  route: string;
  source: string;
  description: string;
  priority: string;
  steps: Array<{ order: number; action: string; description: string; target: string }>;
  assertions: string[];
  playwrightCode: string;
}

export interface E2EScenarioExecutionResult {
  scenarioId: string;
  title: string;
  category: string;
  browser: BrowserEngine;
  viewport: { preset: ViewportPreset; width: number; height: number };
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  errorMessage: string | null;
}

export interface E2ECaptureArtifacts {
  screenshots: Array<{
    id: string;
    scenarioId: string;
    browser: BrowserEngine;
    viewport: ViewportPreset;
    width: number;
    height: number;
    label: string;
    storageKey: string;
    fullPage: boolean;
  }>;
  failureScreenshots: Array<{
    id: string;
    scenarioId: string;
    browser: BrowserEngine;
    viewport: ViewportPreset;
    width: number;
    height: number;
    label: string;
    storageKey: string;
    fullPage: boolean;
  }>;
  consoleErrors: Array<{
    scenarioId: string;
    browser: BrowserEngine;
    viewport: ViewportPreset;
    message: string;
    sourceUrl: string | null;
  }>;
  failedRequests: Array<{
    scenarioId: string;
    browser: BrowserEngine;
    viewport: ViewportPreset;
    method: string;
    url: string;
    statusCode: number;
    failureText: string;
  }>;
  traces: Array<{
    scenarioId: string;
    browser: BrowserEngine;
    viewport: ViewportPreset;
    storageKey: string;
    durationMs: number;
    events: Array<{ name: string; eventType: string; status: string; timestampMs: number }>;
  }>;
  failureTraces: Array<{
    scenarioId: string;
    browser: BrowserEngine;
    viewport: ViewportPreset;
    storageKey: string;
    durationMs: number;
    events: Array<{ name: string; eventType: string; status: string; timestampMs: number }>;
  }>;
  browserMatrix: Array<{
    browser: BrowserEngine;
    total: number;
    passed: number;
    failed: number;
    durationMs: number;
    status: 'passed' | 'failed';
  }>;
  responsiveMatrix: Array<{
    viewport: ViewportPreset;
    width: number;
    height: number;
    total: number;
    passed: number;
    failed: number;
    status: 'passed' | 'failed';
    layoutValidated: boolean;
    horizontalOverflow: boolean;
  }>;
}

export interface E2ERunResponse {
  id: string;
  runId: string;
  repositoryId: string;
  status: string;
  browsers: BrowserEngine[];
  viewports: ViewportPreset[];
  scenarios: E2EScenario[];
  results: E2EScenarioExecutionResult[];
  artifacts: E2ECaptureArtifacts;
  summary: {
    scenariosTotal: number;
    executionsTotal: number;
    passed: number;
    failed: number;
    skipped: number;
    passRatePercent: number;
    totalDurationMs: number;
    screenshotCount: number;
    failureScreenshotCount: number;
    consoleErrorCount: number;
    failedRequestCount: number;
    traceCount: number;
    failureTraceCount: number;
    coveredCategories: string[];
    missingCategories: string[];
  };
  createdAt: string;
}

export interface E2EBehaviorInput {
  name: string;
  route: string;
  action?: string;
  outcome: string;
}

export interface E2ERunArtifactsResponse {
  runId: string;
  repositoryId: string;
  status: string;
  artifacts: E2ECaptureArtifacts;
  summary: {
    screenshotCount: number;
    failureScreenshotCount: number;
    consoleErrorCount: number;
    failedRequestCount: number;
    traceCount: number;
    failureTraceCount: number;
  };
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

export async function listE2ERuns(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<E2ERunResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/e2e-tests`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to load E2E test runs.');
  const data = (await res.json()) as { runs: E2ERunResponse[] };
  return Array.isArray(data.runs) ? data.runs : [];
}

export async function runE2ETests(
  repositoryId: string,
  input: {
    routes?: string[];
    userStories?: string[];
    acceptanceCriteria?: string[];
    behaviors?: E2EBehaviorInput[];
    browsers?: BrowserEngine[];
    viewports?: ViewportPreset[];
  },
): Promise<E2ERunResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/e2e-tests`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to run E2E browser tests.');
  return (await res.json()) as E2ERunResponse;
}

export async function getE2ERun(runId: string, signal?: AbortSignal): Promise<E2ERunResponse> {
  const res = await fetch(`/api/v1/e2e-runs/${encodeURIComponent(runId)}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) throw await parseError(res, 'Unable to load E2E run details.');
  return (await res.json()) as E2ERunResponse;
}

export async function getE2ERunArtifacts(
  runId: string,
  signal?: AbortSignal,
): Promise<E2ERunArtifactsResponse> {
  const res = await fetch(`/api/v1/e2e-runs/${encodeURIComponent(runId)}/artifacts`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) throw await parseError(res, 'Unable to load E2E run artifacts.');
  return (await res.json()) as E2ERunArtifactsResponse;
}
