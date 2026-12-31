export type GithubAccountType = 'Organization' | 'User';
export type GithubInstallationStatus = 'active' | 'pending' | 'suspended' | 'removed';
export type RepositorySyncStatus = 'idle' | 'pending' | 'syncing' | 'synced' | 'error';
export type RepositoryEventType =
  | 'push'
  | 'pull_request'
  | 'ping'
  | 'installation'
  | 'repository'
  | 'other';

export interface GithubInstallationSummary {
  id: string;
  installationId: string;
  organizationId: string;
  githubInstallationId: string;
  accountLogin: string;
  accountType: GithubAccountType;
  status: GithubInstallationStatus;
  installedBy: string | null;
  permissions: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface GithubInstallFlowResponse {
  configured: boolean;
  mode: 'github_app' | 'oauth' | 'unconfigured';
  organizationId: string | null;
  installUrl: string | null;
  callbackUrl: string;
  state: string | null;
  installations: GithubInstallationSummary[];
  message: string;
}

export interface RepositorySummary {
  id: string;
  repositoryId: string;
  organizationId: string;
  installationId: string | null;
  githubRepoId: string | null;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  selectedBranches: string[];
  isSelected: boolean;
  isPrivate: boolean;
  syncStatus: RepositorySyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncedCommitSummary {
  sha: string;
  message: string;
  author: string | null;
  timestamp: string | null;
  added: string[];
  modified: string[];
  removed: string[];
}

export interface RepositoryEventSummary {
  id: string;
  organizationId: string;
  repositoryId: string;
  deliveryId: string;
  eventType: RepositoryEventType;
  action: string | null;
  branch: string | null;
  commitSha: string | null;
  commitMessage: string | null;
  authorName: string | null;
  prNumber: number | null;
  prTitle: string | null;
  changedFiles: string[];
  commits: SyncedCommitSummary[];
  receivedAt: string;
}

export interface RepositoryEventsListResponse {
  repository: {
    id: string;
    organizationId: string;
    fullName: string;
    defaultBranch: string;
    selectedBranches: string[];
    syncStatus: RepositorySyncStatus;
    lastSyncedAt: string | null;
  };
  events: RepositoryEventSummary[];
}

export class ReposApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ReposApiError';
    this.status = status;
  }
}

async function parseError(res: Response, fallback: string): Promise<ReposApiError> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const message = Array.isArray(body.message)
      ? (body.message[0] ?? fallback)
      : typeof body.message === 'string' && body.message.trim().length > 0
        ? body.message
        : fallback;
    return new ReposApiError(message, res.status);
  } catch {
    return new ReposApiError(fallback, res.status);
  }
}

export async function getGithubInstallFlow(
  orgId?: string,
  signal?: AbortSignal,
): Promise<GithubInstallFlowResponse> {
  const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
  const res = await fetch(`/api/v1/installations/github${query}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load GitHub installation status.');
  }
  return (await res.json()) as GithubInstallFlowResponse;
}

export async function registerInstallation(
  orgId: string,
  input: {
    githubInstallationId: string;
    accountLogin: string;
    accountType?: GithubAccountType;
  },
): Promise<GithubInstallationSummary> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/installations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to register GitHub installation.');
  }
  return (await res.json()) as GithubInstallationSummary;
}

export async function listRepositories(
  orgId: string,
  signal?: AbortSignal,
): Promise<RepositorySummary[]> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/repositories`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load repositories.');
  }
  const data = (await res.json()) as { repositories: RepositorySummary[] };
  return Array.isArray(data.repositories) ? data.repositories : [];
}

export async function connectRepository(
  orgId: string,
  input: {
    fullName: string;
    defaultBranch: string;
    selectedBranches: string[];
    installationId?: string;
    isPrivate?: boolean;
  },
): Promise<RepositorySummary> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/repositories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to connect repository.');
  }
  return (await res.json()) as RepositorySummary;
}

export async function updateRepository(
  orgId: string,
  repositoryId: string,
  input: {
    defaultBranch?: string;
    selectedBranches?: string[];
    isSelected?: boolean;
    syncStatus?: RepositorySyncStatus;
  },
): Promise<RepositorySummary> {
  const res = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to update repository.');
  }
  return (await res.json()) as RepositorySummary;
}

export async function disconnectRepository(orgId: string, repositoryId: string): Promise<void> {
  const res = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  if (!res.ok && res.status !== 204) {
    throw await parseError(res, 'Unable to disconnect repository.');
  }
}

export async function listRepositoryEvents(
  repositoryId: string,
  params: { eventType?: string; branch?: string; limit?: number } = {},
  signal?: AbortSignal,
): Promise<RepositoryEventsListResponse> {
  const search = new URLSearchParams();
  if (params.eventType && params.eventType !== 'all') {
    search.set('eventType', params.eventType);
  }
  if (params.branch && params.branch.trim().length > 0) {
    search.set('branch', params.branch.trim());
  }
  if (params.limit) {
    search.set('limit', String(params.limit));
  }
  const suffix = search.toString() ? `?${search.toString()}` : '';
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/events${suffix}`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load repository events.');
  }
  return (await res.json()) as RepositoryEventsListResponse;
}

export interface GithubPermissionsManifest {
  principle: 'least_privilege';
  documentPath: string;
  repositoryPermissions: Array<{ name: string; level: 'read' | 'write'; reason: string }>;
  permissionsMap: Record<string, 'read' | 'write'>;
  excludedPermissions: string[];
  oauthFallbackScopes: string[];
  webhookEvents: string[];
}

export interface RepositoryBranchSummary {
  id: string;
  organizationId: string;
  repositoryId: string;
  name: string;
  headSha: string | null;
  isDefault: boolean;
  lastSyncedAt: string;
}

export interface RepositoryCommitSummary {
  id: string;
  organizationId: string;
  repositoryId: string;
  sha: string;
  branch: string | null;
  message: string;
  authorName: string | null;
  committedAt: string | null;
  addedFiles: string[];
  modifiedFiles: string[];
  removedFiles: string[];
  changedFiles: string[];
}

export interface RepositorySyncResult {
  syncRun: {
    id: string;
    triggerType: 'manual' | 'scheduled' | 'webhook';
    status: string;
    branchesSynced: number;
    commitsSynced: number;
    finishedAt: string | null;
  };
  repository: RepositorySummary;
  branches: RepositoryBranchSummary[];
  commitsSynced: number;
}

export interface RepositoryComparisonResponse {
  repositoryId: string;
  fullName: string;
  base: string;
  head: string;
  baseResolvedSha: string | null;
  headResolvedSha: string | null;
  aheadCount: number;
  behindCount: number;
  addedFiles: string[];
  modifiedFiles: string[];
  removedFiles: string[];
  changedFiles: string[];
  files: Array<{ path: string; status: 'added' | 'modified' | 'removed' }>;
  commits: RepositoryCommitSummary[];
}

export async function getGithubPermissions(
  signal?: AbortSignal,
): Promise<GithubPermissionsManifest | null> {
  const res = await fetch('/api/v1/installations/github/permissions', {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load GitHub permissions policy.');
  }
  const data = (await res.json()) as Partial<GithubPermissionsManifest>;
  if (!Array.isArray(data.repositoryPermissions)) {
    return null;
  }
  return data as GithubPermissionsManifest;
}

export async function syncRepository(
  repositoryId: string,
  input: { triggerType?: 'manual' | 'scheduled' } = { triggerType: 'manual' },
): Promise<RepositorySyncResult> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/sync`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to synchronize repository.');
  }
  return (await res.json()) as RepositorySyncResult;
}

export async function listRepositoryBranches(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryBranchSummary[]> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/branches`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load repository branches.');
  }
  const data = (await res.json()) as { branches: RepositoryBranchSummary[] };
  return Array.isArray(data.branches) ? data.branches : [];
}

export async function listRepositoryCommits(
  repositoryId: string,
  branch?: string,
  signal?: AbortSignal,
): Promise<RepositoryCommitSummary[]> {
  const query = branch ? `?branch=${encodeURIComponent(branch)}` : '';
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/commits${query}`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load repository commits.');
  }
  const data = (await res.json()) as { commits: RepositoryCommitSummary[] };
  return Array.isArray(data.commits) ? data.commits : [];
}

export async function compareRepositoryRefs(
  repositoryId: string,
  base: string,
  head: string,
  signal?: AbortSignal,
): Promise<RepositoryComparisonResponse> {
  const query = new URLSearchParams({ base, head }).toString();
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/compare?${query}`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to compare branches or commits.');
  }
  return (await res.json()) as RepositoryComparisonResponse;
}

export interface PrCheckRunResponse {
  id: string;
  checkRunId: string;
  organizationId: string;
  repositoryId: string;
  repositoryFullName: string | null;
  prNumber: number;
  headSha: string;
  branch: string | null;
  checkName: string;
  executionStatus: string;
  conclusion: string;
  commitStatusState: string;
  testsPassed: number;
  testsFailed: number;
  testsSkipped: number;
  testsTotal: number;
  durationMs: number;
  coveragePercent: number | null;
  summary: string;
  statusDeliveryMode: string;
  statusDeliveryState: string;
  commentEnabled: boolean;
  commentPosted: boolean;
  commentBody: string | null;
  commentDeliveryState: string;
  deliveryNote: string;
  completedAt: string;
  createdAt: string;
}

export interface PrCheckRunsListResponse {
  repositoryId: string;
  fullName: string;
  prCommentsEnabled: boolean;
  prStatusChecksEnabled: boolean;
  checkRuns: PrCheckRunResponse[];
}

export async function listPrChecks(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<PrCheckRunsListResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/pr-checks`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load PR check runs.');
  }
  return (await res.json()) as PrCheckRunsListResponse;
}

export async function publishPrCheck(
  repositoryId: string,
  input: {
    prNumber: number;
    headSha: string;
    branch?: string;
    executionStatus?: 'completed' | 'failed' | 'timeout' | 'cancelled';
    testsPassed: number;
    testsFailed: number;
    testsSkipped: number;
    durationMs?: number;
    coveragePercent?: number;
    summary?: string;
  },
): Promise<PrCheckRunResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/pr-checks`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to publish PR check update.');
  }
  return (await res.json()) as PrCheckRunResponse;
}

export type PipelineTriggerType = 'webhook' | 'ci_api' | 'manual';
export type PipelineRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'blocked';
export type PipelineEnvironment = 'local' | 'dev' | 'staging' | 'ci' | 'production';

export interface PipelineStageRecord {
  name: 'safety_policy' | 'analysis' | 'regression_selection' | 'execution' | 'pr_check';
  status: 'completed' | 'queued' | 'running' | 'skipped' | 'blocked' | 'failed';
  message: string;
  resourceId: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PipelineRunResponse {
  id: string;
  pipelineRunId: string;
  organizationId: string;
  repositoryId: string;
  eventId: string | null;
  deliveryId: string | null;
  triggerType: PipelineTriggerType;
  eventType: string;
  branch: string;
  commitSha: string | null;
  prNumber: number | null;
  environment: PipelineEnvironment;
  status: PipelineRunStatus;
  analysisId: string | null;
  regressionSelectionId: string | null;
  executionId: string | null;
  prCheckRunId: string | null;
  stages: PipelineStageRecord[];
  safetyPolicy: {
    allowed: boolean;
    environment: PipelineEnvironment;
    authorized: boolean;
    destructiveTestingBlocked: boolean;
    safeMode: 'passive_static_only' | 'non_destructive_active';
    reasons: string[];
  };
  humanReviewGates: {
    testSavingRequiresApproval: boolean;
    autoSavedTests: number;
    repairRequiresApproval: boolean;
    autoAppliedRepairs: number;
    note: string;
  };
  summary: {
    changedFilesCount: number;
    selectedTestsCount: number;
    fullSuiteCount: number;
    estimatedSavingsPercent: number;
    executionStatus: string | null;
    prCheckConclusion: string | null;
    commitStatusState: string | null;
    prCommentsEnabled: boolean;
    safeMode: 'passive_static_only' | 'non_destructive_active';
    destructiveTestingBlocked: boolean;
  };
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
}

export interface PipelineRunsListResponse {
  repositoryId: string;
  pipelineRuns: PipelineRunResponse[];
}

export async function listPipelineRuns(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<PipelineRunsListResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/pipeline-runs`,
    {
      credentials: 'include',
      signal,
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to load pipeline runs.');
  }
  return (await res.json()) as PipelineRunsListResponse;
}

export async function triggerPipelineRun(
  repositoryId: string,
  input: {
    branch?: string;
    commitSha?: string;
    prNumber?: number;
    eventType?: 'push' | 'pull_request' | 'manual' | 'ci_trigger';
    environment?: PipelineEnvironment;
    destructiveTestingRequested?: boolean;
    authorized?: boolean;
    changedFiles?: string[];
  },
): Promise<PipelineRunResponse> {
  const res = await fetch(
    `/api/v1/repositories/${encodeURIComponent(repositoryId)}/pipeline-runs`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to trigger CI/CD quality pipeline.');
  }
  return (await res.json()) as PipelineRunResponse;
}
