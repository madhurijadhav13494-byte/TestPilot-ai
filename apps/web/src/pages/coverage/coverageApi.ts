export interface CoverageRatio {
  total: number;
  covered: number;
  percent: number;
}

export interface QualityScorecard {
  overallScore: number;
  grade: string;
  coverageIsSoleMeasure: false;
  disclaimer: string;
  signals: Array<{
    id: string;
    label: string;
    value: number;
    unit: string;
    weight: number;
    status: 'strong' | 'warning' | 'critical';
    detail: string;
  }>;
  recommendations: string[];
}

export interface CoverageReportResponse {
  id: string;
  reportId: string;
  repositoryId: string;
  executionId: string;
  adapter: string;
  commitSha: string | null;
  branch: string;
  metrics: {
    line: CoverageRatio;
    branch: CoverageRatio;
    function: CoverageRatio;
    module: CoverageRatio;
    overallPercent: number;
  };
  modules: Array<{
    module: string;
    filesCount: number;
    line: CoverageRatio;
    branch: CoverageRatio;
    function: CoverageRatio;
    uncoveredLinesCount: number;
  }>;
  uncoveredCode: Array<{
    filePath: string;
    module: string;
    uncoveredLines?: number[];
    uncoveredLineRanges: string[];
    uncoveredBranches?: number[];
    uncoveredFunctions: string[];
    missingCount: number;
    risk: string;
  }>;
  comparison: {
    previousReportId?: string;
    previousCommitSha: string | null;
    currentCommitSha: string | null;
    previousCreatedAt?: string;
    lineDeltaPercent: number;
    branchDeltaPercent: number;
    functionDeltaPercent: number;
    moduleDeltaPercent?: number;
    overallDeltaPercent: number;
    direction: 'improved' | 'regressed' | 'unchanged';
    regressedModules?: Array<{ module: string; deltaPercent: number }>;
    improvedModules?: Array<{ module: string; deltaPercent: number }>;
  } | null;
  scorecard: QualityScorecard;
  createdAt: string;
}

export interface RepositoryCoverageResponse {
  repositoryId: string;
  latest: CoverageReportResponse | null;
  trends: Array<{
    reportId: string;
    executionId?: string;
    commitSha: string | null;
    branch?: string;
    adapter: string;
    linePercent: number;
    branchPercent: number;
    functionPercent: number;
    modulePercent?: number;
    overallScore: number;
    grade: string;
    createdAt: string;
  }>;
  comparison: CoverageReportResponse['comparison'];
  scorecard: QualityScorecard | null;
  reports: CoverageReportResponse[];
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

export async function getRepositoryCoverage(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryCoverageResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/coverage`,
    { credentials: 'include', signal },
  );
  if (!res.ok) throw await parseError(res, 'Unable to load coverage metrics.');
  return (await res.json()) as RepositoryCoverageResponse;
}

export async function submitExecutionCoverage(
  executionId: string,
  input: { format?: string; payload: string; commitSha?: string },
): Promise<CoverageReportResponse> {
  const res = await fetch(
    `/api/v1/executions/${encodeURIComponent(executionId)}/coverage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) throw await parseError(res, 'Unable to ingest coverage report.');
  return (await res.json()) as CoverageReportResponse;
}
