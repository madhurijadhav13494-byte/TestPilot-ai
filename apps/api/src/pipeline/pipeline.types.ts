import type {
  SecurityEnvironment,
  SecurityExecutionPolicyDecision,
} from '../security/policy';

export type PipelineTriggerType = 'webhook' | 'ci_api' | 'manual';
export type PipelineEventType = 'push' | 'pull_request' | 'manual' | 'ci_trigger';
export type PipelineRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'blocked';
export type PipelineStageName =
  | 'safety_policy'
  | 'analysis'
  | 'regression_selection'
  | 'execution'
  | 'pr_check';
export type PipelineStageStatus =
  | 'completed'
  | 'queued'
  | 'running'
  | 'skipped'
  | 'blocked'
  | 'failed';

export interface PipelineStageRecord {
  name: PipelineStageName;
  status: PipelineStageStatus;
  message: string;
  resourceId: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PipelineHumanReviewGates {
  testSavingRequiresApproval: true;
  autoSavedTests: 0;
  repairRequiresApproval: true;
  autoAppliedRepairs: 0;
  note: string;
}

export interface PipelineRunSummary {
  changedFilesCount: number;
  selectedTestsCount: number;
  fullSuiteCount: number;
  estimatedSavingsPercent: number;
  executionStatus: string | null;
  prCheckConclusion: string | null;
  commitStatusState: string | null;
  prCommentsEnabled: boolean;
  safeMode: SecurityExecutionPolicyDecision['safeMode'];
  destructiveTestingBlocked: boolean;
}

export interface PipelineRunResponse {
  id: string;
  pipelineRunId: string;
  organizationId: string;
  repositoryId: string;
  eventId: string | null;
  deliveryId: string | null;
  triggerType: PipelineTriggerType;
  eventType: PipelineEventType;
  branch: string;
  commitSha: string | null;
  prNumber: number | null;
  environment: SecurityEnvironment;
  status: PipelineRunStatus;
  analysisId: string | null;
  regressionSelectionId: string | null;
  executionId: string | null;
  prCheckRunId: string | null;
  stages: PipelineStageRecord[];
  safetyPolicy: SecurityExecutionPolicyDecision;
  humanReviewGates: PipelineHumanReviewGates;
  summary: PipelineRunSummary;
  error: string | null;
  triggeredBy: string | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineRunsListResponse {
  repositoryId: string;
  pipelineRuns: PipelineRunResponse[];
}
