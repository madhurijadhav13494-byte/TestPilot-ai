export type TestPriorityTier = 'critical' | 'high' | 'medium' | 'low';

export interface TestCandidate {
  id?: string;
  target: string;
  name?: string;
  category?: string;
  sourceFile?: string;
  tags?: string[];
  previouslyFailed?: boolean;
  flakyRate?: number;
}

export interface PrioritizationInput {
  changedFiles: string[];
  impactedFiles?: string[];
  impactedSymbols?: string[];
  impactedEndpoints?: string[];
  candidates: TestCandidate[];
  maxResults?: number;
}

export interface PrioritizedTest {
  id: string;
  target: string;
  name: string;
  category: string;
  priorityScore: number;
  tier: TestPriorityTier;
  rank: number;
  reasons: string[];
  matchedKeywords: string[];
}

export interface PrioritizationResult {
  changedFiles: string[];
  detectedDomains: string[];
  expandedKeywords: string[];
  totalCandidates: number;
  prioritizedTests: PrioritizedTest[];
}
