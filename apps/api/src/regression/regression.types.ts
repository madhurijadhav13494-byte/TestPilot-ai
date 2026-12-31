import type { ChangedFunctionInfo, DiffFileChange } from './diff';
import type { ImpactedFileMapping } from './mapping';
import type { TestPriorityTier } from './prioritize';

export type RegressionSelectionMode = 'smart' | 'full';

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
  tier: TestPriorityTier;
  rank: number;
  reasons: string[];
}

export interface RegressionDependencyMap {
  impactedFiles: ImpactedFileMapping[];
  impactedEndpoints: string[];
  impactedSymbols: string[];
  graphStats: {
    nodesCount: number;
    edgesCount: number;
    maxDepthUsed: number;
    directMatches: number;
    transitiveMatches: number;
  };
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
  requestedBy: string | null;
  mode: RegressionSelectionMode;
  baseRef: string;
  headRef: string;
  changedFiles: DiffFileChange[];
  changedFunctions: ChangedFunctionInfo[];
  dependencyMap: RegressionDependencyMap;
  selectedTests: SelectedRegressionTest[];
  fullSuiteTests: SelectedRegressionTest[];
  rationale: string;
  summary: RegressionSelectionSummary;
  createdAt: string;
}
