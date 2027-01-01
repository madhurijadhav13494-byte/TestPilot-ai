export const REPAIR_CLASSIFICATIONS = ['bug', 'broken_test', 'environment'] as const;
export type RepairClassification = (typeof REPAIR_CLASSIFICATIONS)[number];

export const REPAIR_STATUSES = ['proposed', 'approved_pending_rerun', 'rejected'] as const;
export type RepairStatus = (typeof REPAIR_STATUSES)[number];

export interface RepairEvidenceItem {
  type: 'log' | 'stack_trace' | 'assertion' | 'source_code' | 'environment';
  summary: string;
  detail?: string;
}

export interface IncorrectAssumption {
  kind:
    | 'expected_value_mismatch'
    | 'stale_selector'
    | 'contract_drift'
    | 'missing_null_guard'
    | 'timeout_or_race'
    | 'environment_dependency'
    | 'assertion_assumption';
  summary: string;
  detail: string;
  confidence: number;
}

export interface RepairDiagnosis {
  summary: string;
  errorType: string;
  rootCause: string;
  expectedValue: string | null;
  actualValue: string | null;
  filePath: string;
  lineNumber: number | null;
  sourceExcerpt: string | null;
  classification: RepairClassification;
  rationale: string;
  confidence: number;
  recommendedAction: string;
  sourceContextOrigin?: 'provided' | 'artifact' | 'knowledge_graph' | 'none';
}

export interface TestRepairResponse {
  id: string;
  repairId: string;
  organizationId: string;
  repositoryId: string;
  executionId: string;
  approvalProposalId: string | null;
  rerunExecutionId: string | null;
  relevantTests: string[];
  createdBy: string | null;
  decidedBy: string | null;
  testId: string;
  testName: string;
  filePath: string;
  lineNumber: number | null;
  classification: RepairClassification;
  confidence: number;
  status: RepairStatus;
  mergeStatus: 'never_auto_merged' | 'review_required';
  autoMerge: false;
  diagnosis: RepairDiagnosis;
  evidence: RepairEvidenceItem[];
  incorrectAssumptions: IncorrectAssumption[];
  originalContent: string;
  proposedContent: string;
  patchDiff: string;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TestRepairListResponse {
  repositoryId: string;
  repairs: TestRepairResponse[];
}
