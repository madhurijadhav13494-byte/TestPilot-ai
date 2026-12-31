import type { GeneratedTestCase, TestValidationStatus } from '../generation.types';
import type { AssertionBasisRecord } from '../oracles';

export interface SavedRepositoryTest {
  id: string;
  organizationId: string;
  repositoryId: string;
  generationId: string;
  testCaseId: string;
  category: string;
  title: string;
  filePath: string;
  framework: string;
  language: string;
  targetSymbol: string;
  assertionBasis: Record<string, unknown>;
  code: string;
  reviewStatus: 'approved';
  approvedBy: string | null;
  savedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewQueueSummary {
  generationId: string;
  repositoryId: string;
  organizationId: string;
  status: 'generated' | 'validated' | 'approved' | 'rejected';
  validationStatus: TestValidationStatus;
  counts: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    saved: number;
  };
  tests: GeneratedTestCase[];
  assertionBasisRecords: AssertionBasisRecord[];
  savedTestIds: string[];
}

export interface SaveApprovedTestsResponse {
  generationId: string;
  repositoryId: string;
  savedCount: number;
  skippedUnapprovedCount: number;
  savedTests: SavedRepositoryTest[];
}
