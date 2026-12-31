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
