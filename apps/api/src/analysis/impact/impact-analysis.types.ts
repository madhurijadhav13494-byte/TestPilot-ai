export type ImpactRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type ImpactRecommendedScope = 'targeted' | 'expanded' | 'full_suite';

export interface ImpactedFileItem {
  path: string;
  reason: 'direct_change' | 'dependent_module';
  depth: number;
  triggeredBy: string[];
}

export interface ImpactedSymbolItem {
  name: string;
  nodeType: 'function' | 'class';
  filePath: string;
  reason: 'direct_change' | 'dependent_module';
}

export interface ImpactedEndpointItem {
  method: string;
  path: string;
  handler: string | null;
  framework: string;
  filePath: string;
  reason: 'direct_change' | 'dependent_module';
}

export interface ImpactedModelItem {
  name: string;
  kind: string;
  filePath: string;
  reason: 'direct_change' | 'dependent_module';
}

export interface ImpactedTestItem {
  target: string;
  category: string;
  sourceFile: string;
  reason: string;
}

export interface ImpactAnalysisSummaryStats {
  changedFilesCount: number;
  impactedFilesCount: number;
  directChangesCount: number;
  transitiveDependentsCount: number;
  impactedSymbolsCount: number;
  impactedEndpointsCount: number;
  impactedModelsCount: number;
  impactedTestsCount: number;
}

export interface ImpactAnalysisResponse {
  id: string;
  impactAnalysisId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  requestedBy: string | null;
  baseRef: string | null;
  headRef: string | null;
  prNumber: number | null;
  changedFiles: string[];
  impactedFiles: ImpactedFileItem[];
  impactedSymbols: ImpactedSymbolItem[];
  impactedEndpoints: ImpactedEndpointItem[];
  impactedModels: ImpactedModelItem[];
  impactedTests: ImpactedTestItem[];
  riskScore: number;
  riskLevel: ImpactRiskLevel;
  recommendedScope: ImpactRecommendedScope;
  summary: ImpactAnalysisSummaryStats;
  createdAt: string;
}
