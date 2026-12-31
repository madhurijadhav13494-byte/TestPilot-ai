export interface DetectedLanguage {
  name: string;
  fileCount: number;
  percentage: number;
  extensions: string[];
}

export interface DetectedFramework {
  name: string;
  category: string;
  confidence: string;
  evidence: string[];
}

export interface ParsedFunction {
  name: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  params: string[];
  isAsync: boolean;
  isExported: boolean;
  language: string;
  cyclomaticComplexity: number;
}

export interface ParsedClass {
  name: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  extendsName: string | null;
  methods: string[];
  isExported: boolean;
  language: string;
}

export interface ModuleDependencyEdge {
  fromFile: string;
  toModule: string;
  isInternal: boolean;
  resolvedPath: string | null;
}

export interface IdentifiedEndpoint {
  method: string;
  path: string;
  handler: string | null;
  framework: string;
  filePath: string;
  line: number;
}

export interface IdentifiedModel {
  name: string;
  kind: string;
  fields: string[];
  filePath: string;
  line: number;
}

export interface ComplexityReport {
  totalFiles: number;
  totalLines: number;
  totalCodeLines: number;
  averageCyclomaticComplexity: number;
  maxCyclomaticComplexity: number;
  averageMaintainabilityIndex: number;
  highRiskFiles: string[];
}

export interface RepositoryAnalysisResponse {
  id: string;
  analysisId: string;
  organizationId: string;
  repositoryId: string;
  workerJobId: string | null;
  branch: string;
  commitSha: string | null;
  status: string;
  languages: DetectedLanguage[];
  frameworks: DetectedFramework[];
  fileStructure?: {
    totalFiles: number;
    totalDirectories: number;
    maxDepth: number;
    rootDirectories: string[];
    directories: string[];
    testFiles: string[];
    sourceFiles: string[];
  };
  functions: ParsedFunction[];
  classes: ParsedClass[];
  dependencies: ModuleDependencyEdge[];
  callGraph?: Array<{
    caller: string;
    callee: string;
    filePath: string;
    line: number;
    language: string;
    isInternal: boolean;
  }>;
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
  complexity: ComplexityReport;
  summary: {
    filesAnalyzed: number;
    functionsCount: number;
    classesCount: number;
    dependenciesCount: number;
    endpointsCount: number;
    modelsCount: number;
    callEdgesCount?: number;
    testFilesCount?: number;
    nodesCount: number;
    edgesCount: number;
  };
  createdAt: string;
}

export interface CodeNodeSummary {
  id: string;
  nodeType: string;
  name: string;
  qualifiedName: string;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  language: string | null;
  metadata: Record<string, unknown>;
}

export interface CodeEdgeSummary {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  edgeType: string;
}

export interface GraphSearchResponse {
  repositoryId: string;
  query: string;
  nodeType: string | null;
  language: string | null;
  totalNodes: number;
  nodes: CodeNodeSummary[];
  edges: CodeEdgeSummary[];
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

export async function runRepositoryAnalysis(
  repositoryId: string,
  input: {
    branch: string;
    files?: Array<{ path: string; content: string }>;
  },
): Promise<RepositoryAnalysisResponse> {
  const res = await fetch(`/api/v1/repositories/${encodeURIComponent(repositoryId)}/analysis`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to run repository analysis.');
  }
  return (await res.json()) as RepositoryAnalysisResponse;
}

export async function listRepositoryAnalyses(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryAnalysisResponse[]> {
  const res = await fetch(`/api/v1/repositories/${encodeURIComponent(repositoryId)}/analysis`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load repository analyses.');
  }
  const data = (await res.json()) as { analyses: RepositoryAnalysisResponse[] };
  return Array.isArray(data.analyses) ? data.analyses : [];
}

export async function searchKnowledgeGraph(
  repositoryId: string,
  params: { q?: string; nodeType?: string; language?: string; limit?: number } = {},
  signal?: AbortSignal,
): Promise<GraphSearchResponse> {
  const search = new URLSearchParams();
  if (params.q && params.q.trim()) search.set('q', params.q.trim());
  if (params.nodeType && params.nodeType !== 'all') search.set('nodeType', params.nodeType);
  if (params.language && params.language.trim()) search.set('language', params.language.trim());
  if (params.limit) search.set('limit', String(params.limit));
  const suffix = search.toString() ? `?${search.toString()}` : '';
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/graph/search${suffix}`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to search knowledge graph.');
  }
  return (await res.json()) as GraphSearchResponse;
}

export interface ImpactAnalysisResponse {
  id: string;
  impactAnalysisId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  baseRef: string | null;
  headRef: string | null;
  prNumber: number | null;
  changedFiles: string[];
  impactedFiles: Array<{
    path: string;
    reason: 'direct_change' | 'dependent_module';
    depth: number;
    triggeredBy: string[];
  }>;
  impactedSymbols: Array<{
    name: string;
    nodeType: 'function' | 'class';
    filePath: string;
    reason: string;
  }>;
  impactedEndpoints: Array<{
    method: string;
    path: string;
    handler: string | null;
    framework: string;
    filePath: string;
    reason: string;
  }>;
  impactedModels: Array<{
    name: string;
    kind: string;
    filePath: string;
    reason: string;
  }>;
  impactedTests: Array<{
    target: string;
    category: string;
    sourceFile: string;
    reason: string;
  }>;
  riskScore: number;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  recommendedScope: 'targeted' | 'expanded' | 'full_suite';
  summary: {
    changedFilesCount: number;
    impactedFilesCount: number;
    directChangesCount: number;
    transitiveDependentsCount: number;
    impactedSymbolsCount: number;
    impactedEndpointsCount: number;
    impactedModelsCount: number;
    impactedTestsCount: number;
  };
  createdAt: string;
}

export async function runImpactAnalysis(
  repositoryId: string,
  input: {
    changedFiles?: string[];
    baseRef?: string;
    headRef?: string;
    prNumber?: number;
  } = {},
): Promise<ImpactAnalysisResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/impact-analysis`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to run impact analysis.');
  }
  return (await res.json()) as ImpactAnalysisResponse;
}

export async function listImpactAnalyses(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<ImpactAnalysisResponse[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/impact-analysis`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load impact analyses.');
  }
  const data = (await res.json()) as { impactAnalyses: ImpactAnalysisResponse[] };
  return Array.isArray(data.impactAnalyses) ? data.impactAnalyses : [];
}
