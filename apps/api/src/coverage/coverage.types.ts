import type { CoverageAdapterId } from '../adapters/coverage';

export interface CoverageRatio {
  total: number;
  covered: number;
  percent: number;
}

export interface CoverageMetrics {
  line: CoverageRatio;
  branch: CoverageRatio;
  function: CoverageRatio;
  module: CoverageRatio;
  overallPercent: number;
}

export interface ModuleCoverageItem {
  module: string;
  filesCount: number;
  line: CoverageRatio;
  branch: CoverageRatio;
  function: CoverageRatio;
  uncoveredLinesCount: number;
}

export interface UncoveredCodeItem {
  filePath: string;
  module: string;
  uncoveredLines: number[];
  uncoveredLineRanges: string[];
  uncoveredBranches: number[];
  uncoveredFunctions: string[];
  missingCount: number;
  risk: 'high' | 'medium' | 'low';
}

export interface CoverageComparisonDelta {
  previousReportId: string;
  previousCommitSha: string | null;
  currentCommitSha: string | null;
  previousCreatedAt: string;
  lineDeltaPercent: number;
  branchDeltaPercent: number;
  functionDeltaPercent: number;
  moduleDeltaPercent: number;
  overallDeltaPercent: number;
  direction: 'improved' | 'regressed' | 'unchanged';
  regressedModules: Array<{ module: string; deltaPercent: number }>;
  improvedModules: Array<{ module: string; deltaPercent: number }>;
}

export interface QualitySignalItem {
  id: string;
  label: string;
  value: number;
  unit: string;
  weight: number;
  status: 'strong' | 'warning' | 'critical';
  detail: string;
}

export interface QualityScorecard {
  overallScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  coverageIsSoleMeasure: false;
  disclaimer: string;
  signals: QualitySignalItem[];
  recommendations: string[];
}

export interface CoverageTrendPoint {
  reportId: string;
  executionId: string;
  commitSha: string | null;
  branch: string;
  adapter: CoverageAdapterId;
  linePercent: number;
  branchPercent: number;
  functionPercent: number;
  modulePercent: number;
  overallScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  createdAt: string;
}

export interface CoverageReportResponse {
  id: string;
  reportId: string;
  organizationId: string;
  repositoryId: string;
  executionId: string;
  createdBy: string | null;
  adapter: CoverageAdapterId;
  commitSha: string | null;
  branch: string;
  metrics: CoverageMetrics;
  modules: ModuleCoverageItem[];
  uncoveredCode: UncoveredCodeItem[];
  comparison: CoverageComparisonDelta | null;
  scorecard: QualityScorecard;
  createdAt: string;
  updatedAt: string;
}

export interface RepositoryCoverageResponse {
  repositoryId: string;
  latest: CoverageReportResponse | null;
  trends: CoverageTrendPoint[];
  comparison: CoverageComparisonDelta | null;
  scorecard: QualityScorecard | null;
  reports: CoverageReportResponse[];
}
