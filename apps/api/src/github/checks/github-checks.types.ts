export type PrExecutionStatus =
  | 'queued'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled';

export type GithubCheckConclusion =
  | 'success'
  | 'failure'
  | 'neutral'
  | 'cancelled'
  | 'timed_out';

export type GithubCommitStatusState = 'success' | 'failure' | 'pending' | 'error';

export type GithubDeliveryMode = 'github_api' | 'recorded';

export type GithubDeliveryState = 'delivered' | 'recorded_local' | 'disabled' | 'failed';

export interface OrganizationGithubSettingsResponse {
  organizationId: string;
  prStatusChecksEnabled: boolean;
  prCommentsEnabled: boolean;
  checkName: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface PrCheckRunResponse {
  id: string;
  checkRunId: string;
  organizationId: string;
  repositoryId: string;
  repositoryFullName: string | null;
  workerJobId: string | null;
  triggeredBy: string | null;
  prNumber: number;
  headSha: string;
  branch: string | null;
  checkName: string;
  executionStatus: PrExecutionStatus;
  conclusion: GithubCheckConclusion;
  commitStatusState: GithubCommitStatusState;
  testsPassed: number;
  testsFailed: number;
  testsSkipped: number;
  testsTotal: number;
  durationMs: number;
  coveragePercent: number | null;
  summary: string;
  detailsUrl: string | null;
  githubCheckRunId: string | null;
  statusDeliveryMode: GithubDeliveryMode;
  statusDeliveryState: GithubDeliveryState;
  statusDeliveryError: string | null;
  commentEnabled: boolean;
  commentPosted: boolean;
  githubCommentId: string | null;
  commentBody: string | null;
  commentDeliveryState: GithubDeliveryState;
  commentDeliveryError: string | null;
  deliveryNote: string;
  completedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrCheckRunsListResponse {
  repositoryId: string;
  fullName: string;
  prCommentsEnabled: boolean;
  prStatusChecksEnabled: boolean;
  checkRuns: PrCheckRunResponse[];
}
