import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import {
  connectRepositorySchema,
  listEventsQuerySchema,
  updateRepositorySchema,
} from './github.schemas';
import type {
  RepositoriesListResponse,
  RepositoryEventsListResponse,
  RepositoryEventSummary,
  RepositoryEventType,
  RepositorySummary,
  RepositorySyncStatus,
  SyncedCommitSummary,
} from './github.types';

interface RepositoryRow {
  id: string;
  organization_id: string;
  installation_id: string | null;
  github_repo_id: string | null;
  owner: string;
  name: string;
  full_name: string;
  default_branch: string;
  selected_branches: unknown;
  is_selected: boolean;
  is_private: boolean;
  sync_status: string;
  sync_error: string | null;
  last_synced_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RepositoryEventRow {
  id: string;
  organization_id: string;
  repository_id: string;
  delivery_id: string;
  event_type: string;
  action: string | null;
  branch: string | null;
  commit_sha: string | null;
  commit_message: string | null;
  author_name: string | null;
  pr_number: number | null;
  pr_title: string | null;
  changed_files: unknown;
  commits: unknown;
  received_at: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function normalizeSyncStatus(value: string): RepositorySyncStatus {
  if (value === 'pending' || value === 'syncing' || value === 'synced' || value === 'error') {
    return value;
  }
  return 'idle';
}

function normalizeEventType(value: string): RepositoryEventType {
  if (
    value === 'push' ||
    value === 'pull_request' ||
    value === 'ping' ||
    value === 'installation' ||
    value === 'repository'
  ) {
    return value;
  }
  return 'other';
}

function normalizeBranches(raw: unknown, fallbackBranch: string): string[] {
  if (Array.isArray(raw)) {
    const cleaned = Array.from(
      new Set(
        raw
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter((item) => item.length > 0),
      ),
    );
    if (cleaned.length > 0) {
      return cleaned;
    }
  }
  return [fallbackBranch];
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

function normalizeCommits(raw: unknown): SyncedCommitSummary[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      sha: typeof item.sha === 'string' ? item.sha : '',
      message: typeof item.message === 'string' ? item.message : '',
      author: typeof item.author === 'string' ? item.author : null,
      timestamp: typeof item.timestamp === 'string' ? item.timestamp : null,
      added: normalizeStringArray(item.added),
      modified: normalizeStringArray(item.modified),
      removed: normalizeStringArray(item.removed),
    }));
}

function toRepositorySummary(row: RepositoryRow): RepositorySummary {
  return {
    id: row.id,
    repositoryId: row.id,
    organizationId: row.organization_id,
    installationId: row.installation_id,
    githubRepoId: row.github_repo_id,
    owner: row.owner,
    name: row.name,
    fullName: row.full_name,
    defaultBranch: row.default_branch,
    selectedBranches: normalizeBranches(row.selected_branches, row.default_branch),
    isSelected: Boolean(row.is_selected),
    isPrivate: Boolean(row.is_private),
    syncStatus: normalizeSyncStatus(row.sync_status),
    syncError: row.sync_error,
    lastSyncedAt: row.last_synced_at ? toIsoString(row.last_synced_at) : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function toEventSummary(row: RepositoryEventRow): RepositoryEventSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    deliveryId: row.delivery_id,
    eventType: normalizeEventType(row.event_type),
    action: row.action,
    branch: row.branch,
    commitSha: row.commit_sha,
    commitMessage: row.commit_message,
    authorName: row.author_name,
    prNumber: row.pr_number,
    prTitle: row.pr_title,
    changedFiles: normalizeStringArray(row.changed_files),
    commits: normalizeCommits(row.commits),
    receivedAt: toIsoString(row.received_at),
  };
}

@Injectable()
export class GithubRepositoriesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async listRepositories(actorUserId: string, rawOrgId: string): Promise<RepositoriesListResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );

    const res = await this.database.query<RepositoryRow>(
      `SELECT id, organization_id, installation_id, github_repo_id, owner, name, full_name,
              default_branch, selected_branches, is_selected, is_private, sync_status,
              sync_error, last_synced_at, created_at, updated_at
       FROM repositories
       WHERE organization_id = $1
       ORDER BY created_at DESC`,
      [organizationId],
    );

    return {
      organizationId,
      repositories: res.rows.map(toRepositorySummary),
    };
  }

  async connectRepository(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<RepositorySummary> {
    const { organizationId, role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    if (role !== 'admin' && role !== 'developer') {
      throw new ForbiddenException(
        'Only organization admins or developers can connect repositories',
      );
    }

    const parsed = connectRepositorySchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid repository payload',
        errors: details,
      });
    }

    const data = parsed.data;
    const [derivedOwner, derivedName] = data.fullName
      ? data.fullName.split('/')
      : [data.owner!, data.name!];
    const owner = derivedOwner.trim();
    const name = derivedName.trim();
    const fullName = `${owner}/${name}`;
    const defaultBranch = data.defaultBranch;
    const selectedBranches = Array.from(
      new Set(
        data.selectedBranches && data.selectedBranches.length > 0
          ? data.selectedBranches
          : [defaultBranch],
      ),
    );

    if (data.installationId) {
      const installCheck = await this.database.query<{ id: string }>(
        `SELECT id FROM github_installations
         WHERE id = $1 AND organization_id = $2
         LIMIT 1`,
        [data.installationId, organizationId],
      );
      if (installCheck.rows.length === 0) {
        throw new NotFoundException('GitHub installation not found in this organization');
      }
    }

    const res = await this.database.query<RepositoryRow>(
      `INSERT INTO repositories (
         organization_id,
         installation_id,
         github_repo_id,
         owner,
         name,
         full_name,
         default_branch,
         selected_branches,
         is_selected,
         is_private,
         sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, 'pending')
       ON CONFLICT (organization_id, full_name)
       DO UPDATE SET
         installation_id = COALESCE(EXCLUDED.installation_id, repositories.installation_id),
         github_repo_id = COALESCE(EXCLUDED.github_repo_id, repositories.github_repo_id),
         default_branch = EXCLUDED.default_branch,
         selected_branches = EXCLUDED.selected_branches,
         is_selected = EXCLUDED.is_selected,
         is_private = EXCLUDED.is_private,
         sync_status = CASE
           WHEN repositories.sync_status = 'synced' THEN 'synced'
           ELSE 'pending'
         END
       RETURNING id, organization_id, installation_id, github_repo_id, owner, name, full_name,
                 default_branch, selected_branches, is_selected, is_private, sync_status,
                 sync_error, last_synced_at, created_at, updated_at`,
      [
        organizationId,
        data.installationId ?? null,
        data.githubRepoId ?? null,
        owner,
        name,
        fullName,
        defaultBranch,
        JSON.stringify(selectedBranches),
        data.isSelected,
        data.isPrivate,
      ],
    );

    return toRepositorySummary(res.rows[0]);
  }

  async updateRepository(
    actorUserId: string,
    rawOrgId: string,
    rawRepositoryId: string,
    rawInput: unknown,
  ): Promise<RepositorySummary> {
    const { organizationId, role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    if (role !== 'admin' && role !== 'developer') {
      throw new ForbiddenException(
        'Only organization admins or developers can update repositories',
      );
    }

    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const parsed = updateRepositorySchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid repository update payload',
        errors: details,
      });
    }

    const existing = await this.database.query<RepositoryRow>(
      `SELECT id, organization_id, installation_id, github_repo_id, owner, name, full_name,
              default_branch, selected_branches, is_selected, is_private, sync_status,
              sync_error, last_synced_at, created_at, updated_at
       FROM repositories
       WHERE id = $1 AND organization_id = $2
       LIMIT 1`,
      [repositoryId, organizationId],
    );

    if (existing.rows.length === 0) {
      throw new NotFoundException('Repository not found');
    }

    const current = existing.rows[0];
    const nextDefaultBranch = parsed.data.defaultBranch ?? current.default_branch;
    const nextSelectedBranches =
      parsed.data.selectedBranches !== undefined
        ? Array.from(new Set(parsed.data.selectedBranches))
        : normalizeBranches(current.selected_branches, nextDefaultBranch);
    const nextIsSelected = parsed.data.isSelected ?? current.is_selected;
    const nextSyncStatus = parsed.data.syncStatus ?? current.sync_status;
    const nextSyncError =
      parsed.data.syncError !== undefined ? parsed.data.syncError : current.sync_error;

    const updated = await this.database.query<RepositoryRow>(
      `UPDATE repositories
       SET default_branch = $3,
           selected_branches = $4::jsonb,
           is_selected = $5,
           sync_status = $6,
           sync_error = $7
       WHERE id = $1 AND organization_id = $2
       RETURNING id, organization_id, installation_id, github_repo_id, owner, name, full_name,
                 default_branch, selected_branches, is_selected, is_private, sync_status,
                 sync_error, last_synced_at, created_at, updated_at`,
      [
        repositoryId,
        organizationId,
        nextDefaultBranch,
        JSON.stringify(nextSelectedBranches),
        nextIsSelected,
        nextSyncStatus,
        nextSyncError,
      ],
    );

    return toRepositorySummary(updated.rows[0]);
  }

  async disconnectRepository(
    actorUserId: string,
    rawOrgId: string,
    rawRepositoryId: string,
  ): Promise<void> {
    const { organizationId, role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    if (role !== 'admin' && role !== 'developer') {
      throw new ForbiddenException(
        'Only organization admins or developers can disconnect repositories',
      );
    }

    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const res = await this.database.query<{ id: string }>(
      `DELETE FROM repositories
       WHERE id = $1 AND organization_id = $2
       RETURNING id`,
      [repositoryId, organizationId],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException('Repository not found');
    }
  }

  async listRepositoryEvents(
    actorUserId: string,
    rawRepositoryId: string,
    rawQuery: Record<string, unknown> = {},
    expectedOrgId?: string,
  ): Promise<RepositoryEventsListResponse> {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    if (expectedOrgId) {
      await this.organizationsService.requireMembershipOrNotFound(actorUserId, expectedOrgId);
    }

    const repoRes = await this.database.query<RepositoryRow>(
      `SELECT id, organization_id, installation_id, github_repo_id, owner, name, full_name,
              default_branch, selected_branches, is_selected, is_private, sync_status,
              sync_error, last_synced_at, created_at, updated_at
       FROM repositories
       WHERE id = $1
       LIMIT 1`,
      [repositoryId],
    );

    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found');
    }

    if (expectedOrgId && repo.organization_id !== expectedOrgId) {
      throw new NotFoundException('Repository not found');
    }

    // Enforce tenant isolation: returns 404 when caller is not a member of the repo's org
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, repo.organization_id);

    const parsedQuery = listEventsQuerySchema.safeParse(rawQuery);
    if (!parsedQuery.success) {
      throw new BadRequestException({
        message: parsedQuery.error.issues[0]?.message ?? 'Invalid events query',
      });
    }

    const { eventType, branch, limit } = parsedQuery.data;
    const conditions = ['repository_id = $1', 'organization_id = $2'];
    const params: unknown[] = [repo.id, repo.organization_id];

    if (eventType) {
      params.push(eventType);
      conditions.push(`event_type = $${params.length}`);
    }
    if (branch) {
      params.push(branch);
      conditions.push(`branch = $${params.length}`);
    }

    params.push(limit);
    const eventsRes = await this.database.query<RepositoryEventRow>(
      `SELECT id, organization_id, repository_id, delivery_id, event_type, action, branch,
              commit_sha, commit_message, author_name, pr_number, pr_title, changed_files,
              commits, received_at
       FROM repository_events
       WHERE ${conditions.join(' AND ')}
       ORDER BY received_at DESC
       LIMIT $${params.length}`,
      params,
    );

    return {
      repository: {
        id: repo.id,
        organizationId: repo.organization_id,
        fullName: repo.full_name,
        defaultBranch: repo.default_branch,
        selectedBranches: normalizeBranches(repo.selected_branches, repo.default_branch),
        syncStatus: normalizeSyncStatus(repo.sync_status),
        lastSyncedAt: repo.last_synced_at ? toIsoString(repo.last_synced_at) : null,
      },
      events: eventsRes.rows.map(toEventSummary),
    };
  }
}
