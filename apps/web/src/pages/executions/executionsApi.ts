export type ExecutionStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled';

export interface ExecutionSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  coveragePercent: number | null;
}

export interface ExecutionStackTrace {
  testName: string;
  message: string;
  file: string | null;
  line: number | null;
  column: number | null;
  raw: string;
}

export interface ExecutionTestCaseResult {
  name: string;
  file: string | null;
  status: 'passed' | 'failed' | 'skipped' | 'error';
  durationMs: number;
  errorMessage: string | null;
  stackTrace: string | null;
}

export interface TestExecutionResponse {
  id: string;
  executionId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  generationId: string | null;
  workerJobId: string | null;
  workerId: string | null;
  triggeredBy: string | null;
  branch: string;
  commitSha: string | null;
  language: string;
  framework: string;
  environment: string;
  dockerfilePath: string;
  status: ExecutionStatus;
  testTargets: string[];
  command: string[];
  resourceLimits: {
    memoryMb: number;
    cpus: number;
    pidsLimit: number;
  };
  networkPolicy: string;
  timeoutMs: number;
  exitCode: number | null;
  summary: ExecutionSummary;
  testResults: ExecutionTestCaseResult[];
  logs: string[];
  stackTraces: ExecutionStackTrace[];
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionArtifactResponse {
  id: string;
  artifactId: string;
  executionId: string;
  name: string;
  artifactType: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string | null;
  contentText: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutionHistoryEntryResponse {
  id: string;
  historyId: string;
  executionId: string;
  eventType: string;
  status: ExecutionStatus;
  actorType: string;
  actorId: string | null;
  message: string;
  payload: Record<string, unknown>;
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

export async function listExecutions(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<TestExecutionResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/executions`,
    { credentials: 'include', signal },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load test executions.');
  }
  const data = (await res.json()) as { executions: TestExecutionResponse[] };
  return Array.isArray(data.executions) ? data.executions : [];
}

export async function createExecution(
  repositoryId: string,
  input: {
    branch: string;
    language?: string;
    framework?: string;
    testTargets?: string[];
  },
): Promise<TestExecutionResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/executions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to start test execution.');
  }
  return (await res.json()) as TestExecutionResponse;
}

export async function getExecution(
  executionId: string,
  signal?: AbortSignal,
): Promise<TestExecutionResponse> {
  const res = await fetch(`/api/v1/executions/${encodeURIComponent(executionId)}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load execution detail.');
  }
  return (await res.json()) as TestExecutionResponse;
}

export async function listExecutionArtifacts(
  executionId: string,
  signal?: AbortSignal,
): Promise<ExecutionArtifactResponse[]> {
  const res = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/artifacts`,
    { credentials: 'include', signal },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load execution artifacts.');
  }
  const data = (await res.json()) as { artifacts: ExecutionArtifactResponse[] };
  return Array.isArray(data.artifacts) ? data.artifacts : [];
}

export async function getExecutionArtifact(
  executionId: string,
  artifactId: string,
  signal?: AbortSignal,
): Promise<ExecutionArtifactResponse> {
  const res = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/artifacts/${encodeURIComponent(artifactId)}`,
    { credentials: 'include', signal },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load artifact content.');
  }
  return (await res.json()) as ExecutionArtifactResponse;
}

export async function listExecutionHistory(
  executionId: string,
  signal?: AbortSignal,
): Promise<ExecutionHistoryEntryResponse[]> {
  const res = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/history`,
    { credentials: 'include', signal },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load execution history.');
  }
  const data = (await res.json()) as { history: ExecutionHistoryEntryResponse[] };
  return Array.isArray(data.history) ? data.history : [];
}
