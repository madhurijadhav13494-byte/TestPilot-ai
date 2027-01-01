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

export interface GithubInstallationsListResponse {
  organizationId: string;
  installations: GithubInstallationSummary[];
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

export interface RepositoriesListResponse {
  organizationId: string;
  repositories: RepositorySummary[];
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

export interface WebhookProcessResult {
  status: 'processed' | 'accepted' | 'duplicate' | 'ignored';
  duplicate: boolean;
  deliveryId: string;
  eventType: RepositoryEventType;
  repositoryId: string | null;
  eventId: string | null;
  changedFilesCount: number;
  commitsCount: number;
  branch: string | null;
  commitSha: string | null;
  pipelineRunId?: string | null;
  pipelineStatus?: string | null;
  processingMode?: 'async' | 'async_worker' | 'async_deferred';
  ackLatencyMs?: number;
  ackSlaMs?: number;
  withinSla?: boolean;
  encryptedAtRest?: boolean;
}

export type SyncTriggerType = 'manual' | 'scheduled' | 'webhook';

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

export interface RepositorySyncRunSummary {
  id: string;
  organizationId: string;
  repositoryId: string;
  triggeredBy: string | null;
  triggerType: SyncTriggerType;
  status: 'queued' | 'running' | 'synced' | 'error';
  branchesSynced: number;
  commitsSynced: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface RepositorySyncResult {
  syncRun: RepositorySyncRunSummary;
  repository: RepositorySummary;
  branches: RepositoryBranchSummary[];
  commitsSynced: number;
}

export interface RepositoryComparisonFile {
  path: string;
  status: 'added' | 'modified' | 'removed';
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
  files: RepositoryComparisonFile[];
  commits: RepositoryCommitSummary[];
}
