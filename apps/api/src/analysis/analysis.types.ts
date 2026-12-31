export interface AnalysisFileInput {
  path: string;
  content: string;
}

export interface DetectedLanguage {
  name: string;
  fileCount: number;
  percentage: number;
  extensions: string[];
}

export interface DetectedFramework {
  name: string;
  category: 'backend' | 'frontend' | 'testing' | 'orm' | 'tooling';
  confidence: 'high' | 'medium';
  evidence: string[];
}

export interface ParsedFunction {
  name: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  params: string[];
  signature?: string;
  isAsync: boolean;
  isExported: boolean;
  language: string;
  cyclomaticComplexity: number;
}

export interface CallGraphEdge {
  caller: string;
  callee: string;
  filePath: string;
  line: number;
  language: string;
  isInternal: boolean;
}

export interface FileStructureSummary {
  totalFiles: number;
  totalDirectories: number;
  maxDepth: number;
  rootDirectories: string[];
  directories: string[];
  testFiles: string[];
  sourceFiles: string[];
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

export interface ParsedImport {
  filePath: string;
  source: string;
  specifiers: string[];
  isRelative: boolean;
  line: number;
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
  kind: 'sql_table' | 'entity' | 'prisma_model' | 'mongoose_schema' | 'sqlalchemy_model';
  fields: string[];
  filePath: string;
  line: number;
}

export interface FileComplexityMetric {
  filePath: string;
  language: string;
  totalLines: number;
  codeLines: number;
  commentLines: number;
  blankLines: number;
  cyclomaticComplexity: number;
  functionCount: number;
  maintainabilityIndex: number;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
}

export interface ComplexityReport {
  totalFiles: number;
  totalLines: number;
  totalCodeLines: number;
  averageCyclomaticComplexity: number;
  maxCyclomaticComplexity: number;
  averageMaintainabilityIndex: number;
  highRiskFiles: string[];
  files: FileComplexityMetric[];
}

export interface DetectedConventions {
  primaryLanguage: string;
  primaryTestFramework: string;
  quoteStyle: 'single' | 'double';
  importStyle: 'esm' | 'commonjs' | 'python' | 'go';
  testFileSuffix: string;
  usesTypeScript: boolean;
  assertionLibrary: string;
}

export type CodeNodeType =
  | 'file'
  | 'module'
  | 'function'
  | 'class'
  | 'endpoint'
  | 'model'
  | 'test';
export type CodeEdgeType =
  | 'contains'
  | 'imports'
  | 'depends_on'
  | 'exposes'
  | 'uses_model'
  | 'calls';

export interface CodeNodeSummary {
  id: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string;
  nodeType: CodeNodeType;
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
  organizationId: string;
  repositoryId: string;
  analysisId: string;
  sourceNodeId: string;
  targetNodeId: string;
  edgeType: CodeEdgeType;
  metadata: Record<string, unknown>;
}

export interface AnalysisSummaryStats {
  filesAnalyzed: number;
  functionsCount: number;
  classesCount: number;
  importsCount: number;
  dependenciesCount: number;
  endpointsCount: number;
  modelsCount: number;
  callEdgesCount?: number;
  testFilesCount?: number;
  nodesCount: number;
  edgesCount: number;
}

export interface RepositoryAnalysisResponse {
  id: string;
  analysisId: string;
  organizationId: string;
  repositoryId: string;
  requestedBy: string | null;
  workerJobId: string | null;
  branch: string;
  commitSha: string | null;
  status: 'queued' | 'running' | 'completed' | 'failed';
  languages: DetectedLanguage[];
  frameworks: DetectedFramework[];
  fileStructure: FileStructureSummary;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  imports: ParsedImport[];
  dependencies: ModuleDependencyEdge[];
  callGraph: CallGraphEdge[];
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
  complexity: ComplexityReport;
  conventions: DetectedConventions;
  summary: AnalysisSummaryStats;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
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
