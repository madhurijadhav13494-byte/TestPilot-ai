export type RegressionSelectionMode = 'smart' | 'full';

export interface DiffFileChange {
  path: string;
  status: 'added' | 'modified' | 'removed';
  commits: string[];
}

export interface ChangedFunctionInfo {
  name: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  kind: 'function' | 'method' | 'class' | 'endpoint';
  reason: string;
  cyclomaticComplexity?: number;
}

export interface SelectedRegressionTest {
  id: string;
  target: string;
  name: string;
  category: string;
  sourceType: 'graph_test_node' | 'saved_test' | 'generated_test' | 'manual';
  sourceFile?: string;
  selected: boolean;
  selectionReason: string;
  dependencyPath: string[];
  depth: number | null;
  priorityScore: number;
  tier: 'critical' | 'high' | 'medium' | 'low';
  rank: number;
  reasons: string[];
}

export interface RegressionSelectionSummary {
  changedFilesCount: number;
  changedFunctionsCount: number;
  impactedFilesCount: number;
  selectedTestsCount: number;
  fullSuiteCount: number;
  skippedTestsCount: number;
  estimatedSavingsPercent: number;
  detectedDomains: string[];
}

export interface RegressionSelectionResponse {
  id: string;
  selectionId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  mode: RegressionSelectionMode;
  baseRef: string;
  headRef: string;
  changedFiles: DiffFileChange[];
  changedFunctions: ChangedFunctionInfo[];
  selectedTests: SelectedRegressionTest[];
  fullSuiteTests: SelectedRegressionTest[];
  rationale: string;
  summary: RegressionSelectionSummary;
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

export async function runRegressionSelection(
  repositoryId: string,
  input: {
    mode: RegressionSelectionMode;
    baseRef?: string;
    headRef?: string;
    changedFiles?: string[];
  },
): Promise<RegressionSelectionResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/regression-selection`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to run regression selection.');
  }
  return (await res.json()) as RegressionSelectionResponse;
}

export async function listRegressionSelections(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RegressionSelectionResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/regression-selection`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load regression selections.');
  }
  const data = (await res.json()) as { selections: RegressionSelectionResponse[] };
  return Array.isArray(data.selections) ? data.selections : [];
}
