export const TEST_CATEGORIES = [
  'unit',
  'integration',
  'api',
  'e2e',
  'regression',
  'boundary',
  'negative',
  'error-handling',
  'db-validation',
] as const;

export type TestCategory = (typeof TEST_CATEGORIES)[number];
export type TestValidationStatus = 'valid' | 'warning' | 'invalid';
export type TestReviewStatus = 'pending' | 'approved' | 'rejected';

export interface GeneratedTestCase {
  id: string;
  category: TestCategory;
  title: string;
  filePath: string;
  framework: string;
  language: string;
  targetSymbol: string;
  assertionBasis: string;
  validationStatus: TestValidationStatus;
  validationIssues: string[];
  reviewStatus: TestReviewStatus;
  reviewComment?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  code: string;
}

export interface TestGenerationConventions {
  primaryLanguage: string;
  framework: string;
  quoteStyle: 'single' | 'double';
  importStyle: 'esm' | 'commonjs' | 'python' | 'go';
  testFileSuffix: string;
  assertionLibrary: string;
  reusedFromAnalysis: boolean;
}

import type { AssertionBasisRecord } from './oracles';
import type { BatchValidationPipelineResult } from './validation';

export interface TestGenerationResponse {
  id: string;
  generationId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  createdBy: string | null;
  categories: TestCategory[];
  framework: string;
  language: string;
  status: 'generated' | 'validated' | 'approved' | 'rejected';
  validationStatus: TestValidationStatus;
  validationIssues: string[];
  validationPipeline?: BatchValidationPipelineResult | null;
  assertionBasisRecords?: AssertionBasisRecord[];
  conventionsUsed: TestGenerationConventions;
  generatedTests: GeneratedTestCase[];
  createdAt: string;
  updatedAt: string;
}
