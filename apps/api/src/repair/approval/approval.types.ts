export const REPAIR_APPROVAL_STATUSES = [
  'pending_review',
  'approved_pending_rerun',
  'rejected',
] as const;

export type RepairApprovalStatus = (typeof REPAIR_APPROVAL_STATUSES)[number];

export type RepairMergeStatus = 'never_auto_merged' | 'review_required';

export interface RepairApprovalResponse {
  id: string;
  proposalId: string;
  organizationId: string;
  repositoryId: string;
  sourceExecutionId: string | null;
  rerunExecutionId: string | null;
  createdBy: string | null;
  decidedBy: string | null;
  title: string;
  filePath: string;
  branch: string;
  rationale: string;
  originalContent: string;
  proposedContent: string;
  reviewPatch: string;
  relevantTests: string[];
  status: RepairApprovalStatus;
  mergeStatus: RepairMergeStatus;
  autoMerge: false;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepairApprovalListResponse {
  repositoryId: string;
  proposals: RepairApprovalResponse[];
}
