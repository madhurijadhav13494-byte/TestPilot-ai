import type { ModuleDependencyEdge } from '../../analysis';

export interface GraphNodeRecord {
  id: string;
  nodeType: string;
  name: string;
  qualifiedName?: string;
  filePath: string;
}

export interface GraphEdgeRecord {
  sourceNodeId: string;
  targetNodeId: string;
  edgeType: string;
}

export interface CandidateTestRecord {
  id: string;
  target: string;
  name: string;
  category: string;
  sourceFile?: string;
  sourceType: 'graph_test_node' | 'saved_test' | 'generated_test' | 'manual';
  tags?: string[];
  previouslyFailed?: boolean;
}

export interface DependencyMappingInput {
  changedFiles: string[];
  nodes: GraphNodeRecord[];
  edges: GraphEdgeRecord[];
  dependencies?: ModuleDependencyEdge[];
  candidateTests?: CandidateTestRecord[];
  maxDepth?: number;
}

export interface ImpactedFileMapping {
  filePath: string;
  depth: number;
  via: string[];
  impactType: 'direct' | 'transitive';
}

export interface MappedTestEntry {
  id: string;
  target: string;
  name: string;
  category: string;
  sourceType: CandidateTestRecord['sourceType'];
  sourceFile?: string;
  depth: number;
  dependencyPath: string[];
  rationale: string;
  previouslyFailed?: boolean;
}

export interface DependencyMappingResult {
  changedFiles: string[];
  impactedFiles: ImpactedFileMapping[];
  impactedEndpoints: string[];
  impactedSymbols: string[];
  mappedTests: MappedTestEntry[];
  allKnownTests: CandidateTestRecord[];
  graphStats: {
    nodesCount: number;
    edgesCount: number;
    maxDepthUsed: number;
    directMatches: number;
    transitiveMatches: number;
  };
}
