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
  compareRefsQuerySchema,
  connectRepositorySchema,
  listCommitsQuerySchema,
  listEventsQuerySchema,
  syncRepositorySchema,
  updateRepositorySchema,
} from './github.schemas';
import type {
  RepositoriesListResponse,
  RepositoryBranchSummary,
  RepositoryCommitSummary,
  RepositoryComparisonFile,
  RepositoryComparisonResponse,
  RepositoryEventsListResponse,
  RepositoryEventSummary,
  RepositoryEventType,
  RepositorySummary,
  RepositorySyncResult,
  RepositorySyncRunSummary,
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

interface RepositoryBranchRow {
  id: string;
  organization_id: string;
  repository_id: string;
  name: string;
  head_sha: string | null;
  is_default: boolean;
  last_synced_at: Date | string;
}

interface RepositoryCommitRow {
  id: string;
  organization_id: string;
  repository_id: string;
  sha: string;
  branch: string | null;
  message: string;
  author_name: string | null;
  committed_at: Date | string | null;
  added_files: unknown;
  modified_files: unknown;
  removed_files: unknown;
  changed_files: unknown;
}

interface RepositorySyncRunRow {
  id: string;
  organization_id: string;
  repository_id: string;
  triggered_by: string | null;
  trigger_type: string;
  status: string;
  branches_synced: number;
  commits_synced: number;
  error: string | null;
  started_at: Date | string;
  finished_at: Date | string | null;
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

  private async getAccessibleRepository(
    actorUserId: string,
    rawRepositoryId: string,
    expectedOrgId?: string,
  ): Promise<{ repo: RepositoryRow; role: string }> {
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
    if (!repo || (expectedOrgId && repo.organization_id !== expectedOrgId)) {
      throw new NotFoundException('Repository not found');
    }

    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      repo.organization_id,
    );
    return { repo, role: membership.role };
  }

  private toBranchSummary(row: RepositoryBranchRow): RepositoryBranchSummary {
    return {
      id: row.id,
      organizationId: row.organization_id,
      repositoryId: row.repository_id,
      name: row.name,
      headSha: row.head_sha,
      isDefault: Boolean(row.is_default),
      lastSyncedAt: toIsoString(row.last_synced_at),
    };
  }

  private toCommitSummary(row: RepositoryCommitRow): RepositoryCommitSummary {
    return {
      id: row.id,
      organizationId: row.organization_id,
      repositoryId: row.repository_id,
      sha: row.sha,
      branch: row.branch,
      message: row.message ?? '',
      authorName: row.author_name,
      committedAt: row.committed_at ? toIsoString(row.committed_at) : null,
      addedFiles: normalizeStringArray(row.added_files),
      modifiedFiles: normalizeStringArray(row.modified_files),
      removedFiles: normalizeStringArray(row.removed_files),
      changedFiles: normalizeStringArray(row.changed_files),
    };
  }

  private toSyncRunSummary(row: RepositorySyncRunRow): RepositorySyncRunSummary {
    const trigger =
      row.trigger_type === 'scheduled' || row.trigger_type === 'webhook'
        ? row.trigger_type
        : 'manual';
    const status =
      row.status === 'queued' || row.status === 'running' || row.status === 'error'
        ? row.status
        : 'synced';
    return {
      id: row.id,
      organizationId: row.organization_id,
      repositoryId: row.repository_id,
      triggeredBy: row.triggered_by,
      triggerType: trigger,
      status,
      branchesSynced: Number(row.branches_synced ?? 0),
      commitsSynced: Number(row.commits_synced ?? 0),
      error: row.error,
      startedAt: toIsoString(row.started_at),
      finishedAt: row.finished_at ? toIsoString(row.finished_at) : null,
    };
  }

  async syncRepository(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
    expectedOrgId?: string,
  ): Promise<RepositorySyncResult> {
    const { repo, role } = await this.getAccessibleRepository(
      actorUserId,
      rawRepositoryId,
      expectedOrgId,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot trigger repository synchronization');
    }

    const parsed = syncRepositorySchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid repository sync payload',
        errors: details,
      });
    }

    const { triggerType, branches: inputBranches, commits: inputCommits } = parsed.data;
    const selectedBranches = normalizeBranches(repo.selected_branches, repo.default_branch);

    return this.database.withTransaction(async (client) => {
      // Load events so sync reconciles branch heads and commits recorded via webhooks
      const eventsRes = await client.query<RepositoryEventRow>(
        `SELECT id, organization_id, repository_id, delivery_id, event_type, action, branch,
                commit_sha, commit_message, author_name, pr_number, pr_title, changed_files,
                commits, received_at
         FROM repository_events
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY received_at DESC
         LIMIT 200`,
        [repo.id, repo.organization_id],
      );

      const branchHeadMap = new Map<string, string | null>();
      for (const name of selectedBranches) {
        branchHeadMap.set(name, null);
      }
      if (!branchHeadMap.has(repo.default_branch)) {
        branchHeadMap.set(repo.default_branch, null);
      }

      const commitMap = new Map<
        string,
        {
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
      >();

      for (const ev of eventsRes.rows) {
        if (ev.branch) {
          if (!branchHeadMap.has(ev.branch) || branchHeadMap.get(ev.branch) === null) {
            branchHeadMap.set(ev.branch, ev.commit_sha ?? null);
          }
        }
        const evCommits = normalizeCommits(ev.commits);
        for (const c of evCommits) {
          if (!c.sha) continue;
          const allChanged = Array.from(new Set([...c.added, ...c.modified, ...c.removed]));
          if (!commitMap.has(c.sha)) {
            commitMap.set(c.sha, {
              sha: c.sha,
              branch: ev.branch,
              message: c.message,
              authorName: c.author ?? ev.author_name,
              committedAt: c.timestamp ?? toIsoString(ev.received_at),
              addedFiles: c.added,
              modifiedFiles: c.modified,
              removedFiles: c.removed,
              changedFiles: allChanged,
            });
          }
        }
        if (ev.commit_sha && !commitMap.has(ev.commit_sha)) {
          const files = normalizeStringArray(ev.changed_files);
          commitMap.set(ev.commit_sha, {
            sha: ev.commit_sha,
            branch: ev.branch,
            message: ev.commit_message ?? ev.pr_title ?? '',
            authorName: ev.author_name,
            committedAt: toIsoString(ev.received_at),
            addedFiles: [],
            modifiedFiles: files,
            removedFiles: [],
            changedFiles: files,
          });
        }
      }

      if (inputBranches) {
        for (const b of inputBranches) {
          branchHeadMap.set(b.name, b.headSha ?? branchHeadMap.get(b.name) ?? null);
        }
      }

      if (inputCommits) {
        for (const c of inputCommits) {
          const changedFiles = Array.from(
            new Set([...c.addedFiles, ...c.modifiedFiles, ...c.removedFiles]),
          );
          commitMap.set(c.sha, {
            sha: c.sha,
            branch: c.branch ?? repo.default_branch,
            message: c.message,
            authorName: c.authorName ?? null,
            committedAt: c.committedAt ?? new Date().toISOString(),
            addedFiles: c.addedFiles,
            modifiedFiles: c.modifiedFiles,
            removedFiles: c.removedFiles,
            changedFiles,
          });
          if (c.branch && (!branchHeadMap.has(c.branch) || !branchHeadMap.get(c.branch))) {
            branchHeadMap.set(c.branch, c.sha);
          }
        }
      }

      const persistedBranches: RepositoryBranchSummary[] = [];
      for (const [branchName, headSha] of branchHeadMap.entries()) {
        const bRes = await client.query<RepositoryBranchRow>(
          `INSERT INTO repository_branches (
             organization_id, repository_id, name, head_sha, is_default, last_synced_at
           )
           VALUES ($1, $2, $3, $4, $5, NOW())
           ON CONFLICT (repository_id, name)
           DO UPDATE SET
             head_sha = COALESCE(EXCLUDED.head_sha, repository_branches.head_sha),
             is_default = EXCLUDED.is_default,
             last_synced_at = NOW()
           RETURNING id, organization_id, repository_id, name, head_sha, is_default, last_synced_at`,
          [repo.organization_id, repo.id, branchName, headSha, branchName === repo.default_branch],
        );
        persistedBranches.push(this.toBranchSummary(bRes.rows[0]));
      }

      let commitsSynced = 0;
      for (const c of commitMap.values()) {
        await client.query(
          `INSERT INTO repository_commits (
             organization_id, repository_id, sha, branch, message, author_name, committed_at,
             added_files, modified_files, removed_files, changed_files
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb)
           ON CONFLICT (repository_id, sha)
           DO UPDATE SET
             branch = COALESCE(EXCLUDED.branch, repository_commits.branch),
             message = CASE WHEN EXCLUDED.message <> '' THEN EXCLUDED.message ELSE repository_commits.message END,
             author_name = COALESCE(EXCLUDED.author_name, repository_commits.author_name),
             committed_at = COALESCE(EXCLUDED.committed_at, repository_commits.committed_at),
             added_files = EXCLUDED.added_files,
             modified_files = EXCLUDED.modified_files,
             removed_files = EXCLUDED.removed_files,
             changed_files = EXCLUDED.changed_files`,
          [
            repo.organization_id,
            repo.id,
            c.sha,
            c.branch,
            c.message,
            c.authorName,
            c.committedAt,
            JSON.stringify(c.addedFiles),
            JSON.stringify(c.modifiedFiles),
            JSON.stringify(c.removedFiles),
            JSON.stringify(c.changedFiles),
          ],
        );
        commitsSynced += 1;
      }

      const nextSelectedBranches = Array.from(
        new Set([...selectedBranches, ...Array.from(branchHeadMap.keys())]),
      );

      const updatedRepoRes = await client.query<RepositoryRow>(
        `UPDATE repositories
         SET sync_status = 'synced',
             sync_error = NULL,
             selected_branches = $3::jsonb,
             last_synced_at = NOW()
         WHERE id = $1 AND organization_id = $2
         RETURNING id, organization_id, installation_id, github_repo_id, owner, name, full_name,
                   default_branch, selected_branches, is_selected, is_private, sync_status,
                   sync_error, last_synced_at, created_at, updated_at`,
        [repo.id, repo.organization_id, JSON.stringify(nextSelectedBranches)],
      );

      const runRes = await client.query<RepositorySyncRunRow>(
        `INSERT INTO repository_sync_runs (
           organization_id, repository_id, triggered_by, trigger_type, status,
           branches_synced, commits_synced, started_at, finished_at
         )
         VALUES ($1, $2, $3, $4, 'synced', $5, $6, NOW(), NOW())
         RETURNING id, organization_id, repository_id, triggered_by, trigger_type, status,
                   branches_synced, commits_synced, error, started_at, finished_at`,
        [
          repo.organization_id,
          repo.id,
          actorUserId,
          triggerType,
          persistedBranches.length,
          commitsSynced,
        ],
      );

      return {
        syncRun: this.toSyncRunSummary(runRes.rows[0]),
        repository: toRepositorySummary(updatedRepoRes.rows[0]),
        branches: persistedBranches,
        commitsSynced,
      };
    });
  }

  async listBranches(
    actorUserId: string,
    rawRepositoryId: string,
    expectedOrgId?: string,
  ): Promise<{ repositoryId: string; branches: RepositoryBranchSummary[] }> {
    const { repo } = await this.getAccessibleRepository(actorUserId, rawRepositoryId, expectedOrgId);
    const res = await this.database.query<RepositoryBranchRow>(
      `SELECT id, organization_id, repository_id, name, head_sha, is_default, last_synced_at
       FROM repository_branches
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY is_default DESC, name ASC`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      branches: res.rows.map((row) => this.toBranchSummary(row)),
    };
  }

  async listCommits(
    actorUserId: string,
    rawRepositoryId: string,
    rawQuery: Record<string, unknown> = {},
    expectedOrgId?: string,
  ): Promise<{ repositoryId: string; commits: RepositoryCommitSummary[] }> {
    const { repo } = await this.getAccessibleRepository(actorUserId, rawRepositoryId, expectedOrgId);
    const parsed = listCommitsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid commits query',
      });
    }

    const params: unknown[] = [repo.id, repo.organization_id];
    const conditions = ['repository_id = $1', 'organization_id = $2'];
    if (parsed.data.branch) {
      params.push(parsed.data.branch);
      conditions.push(`branch = $${params.length}`);
    }
    params.push(parsed.data.limit);

    const res = await this.database.query<RepositoryCommitRow>(
      `SELECT id, organization_id, repository_id, sha, branch, message, author_name, committed_at,
              added_files, modified_files, removed_files, changed_files
       FROM repository_commits
       WHERE ${conditions.join(' AND ')}
       ORDER BY committed_at DESC NULLS LAST, created_at DESC
       LIMIT $${params.length}`,
      params,
    );

    return {
      repositoryId: repo.id,
      commits: res.rows.map((row) => this.toCommitSummary(row)),
    };
  }

  async listSyncRuns(
    actorUserId: string,
    rawRepositoryId: string,
    expectedOrgId?: string,
  ): Promise<{ repositoryId: string; syncRuns: RepositorySyncRunSummary[] }> {
    const { repo } = await this.getAccessibleRepository(actorUserId, rawRepositoryId, expectedOrgId);
    const res = await this.database.query<RepositorySyncRunRow>(
      `SELECT id, organization_id, repository_id, triggered_by, trigger_type, status,
              branches_synced, commits_synced, error, started_at, finished_at
       FROM repository_sync_runs
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      syncRuns: res.rows.map((row) => this.toSyncRunSummary(row)),
    };
  }

  async compareRefs(
    actorUserId: string,
    rawRepositoryId: string,
    rawQuery: Record<string, unknown>,
    expectedOrgId?: string,
  ): Promise<RepositoryComparisonResponse> {
    const { repo } = await this.getAccessibleRepository(actorUserId, rawRepositoryId, expectedOrgId);
    const parsed = compareRefsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Both base and head are required',
      });
    }

    const { base, head } = parsed.data;
    const [branchesRes, commitsRes] = await Promise.all([
      this.database.query<RepositoryBranchRow>(
        `SELECT id, organization_id, repository_id, name, head_sha, is_default, last_synced_at
         FROM repository_branches
         WHERE repository_id = $1 AND organization_id = $2`,
        [repo.id, repo.organization_id],
      ),
      this.database.query<RepositoryCommitRow>(
        `SELECT id, organization_id, repository_id, sha, branch, message, author_name, committed_at,
                added_files, modified_files, removed_files, changed_files
         FROM repository_commits
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY committed_at DESC NULLS LAST, created_at DESC`,
        [repo.id, repo.organization_id],
      ),
    ]);

    const branches = branchesRes.rows.map((row) => this.toBranchSummary(row));
    const allCommits = commitsRes.rows.map((row) => this.toCommitSummary(row));

    const branchByName = new Map(branches.map((b) => [b.name, b]));
    const baseBranch = branchByName.get(base);
    const headBranch = branchByName.get(head);

    const baseSha = baseBranch ? baseBranch.headSha : base;
    const headSha = headBranch ? headBranch.headSha : head;

    const baseCommits = baseBranch
      ? allCommits.filter((c) => c.branch === base)
      : allCommits.filter((c) => c.sha === base || c.sha.startsWith(base));
    const headCommits = headBranch
      ? allCommits.filter((c) => c.branch === head)
      : allCommits.filter((c) => c.sha === head || c.sha.startsWith(head));

    const baseShaSet = new Set(baseCommits.map((c) => c.sha));
    const headShaSet = new Set(headCommits.map((c) => c.sha));

    const diffCommits = headCommits.filter((c) => !baseShaSet.has(c.sha));
    const behindCommits = baseCommits.filter((c) => !headShaSet.has(c.sha));

    const addedSet = new Set<string>();
    const modifiedSet = new Set<string>();
    const removedSet = new Set<string>();

    const sourceCommitsForDiff = diffCommits.length > 0 || base === head ? diffCommits : headCommits;
    for (const c of sourceCommitsForDiff) {
      for (const f of c.addedFiles) addedSet.add(f);
      for (const f of c.modifiedFiles) modifiedSet.add(f);
      for (const f of c.removedFiles) removedSet.add(f);
      for (const f of c.changedFiles) {
        if (!addedSet.has(f) && !removedSet.has(f)) {
          modifiedSet.add(f);
        }
      }
    }

    // Reconcile file status precedence (removed > added > modified)
    for (const f of addedSet) modifiedSet.delete(f);
    for (const f of removedSet) {
      addedSet.delete(f);
      modifiedSet.delete(f);
    }

    const addedFiles = Array.from(addedSet).sort();
    const modifiedFiles = Array.from(modifiedSet).sort();
    const removedFiles = Array.from(removedSet).sort();
    const changedFiles = Array.from(new Set([...addedFiles, ...modifiedFiles, ...removedFiles])).sort();

    const files: RepositoryComparisonFile[] = [
      ...addedFiles.map((path) => ({ path, status: 'added' as const })),
      ...modifiedFiles.map((path) => ({ path, status: 'modified' as const })),
      ...removedFiles.map((path) => ({ path, status: 'removed' as const })),
    ].sort((a, b) => a.path.localeCompare(b.path));

    return {
      repositoryId: repo.id,
      fullName: repo.full_name,
      base,
      head,
      baseResolvedSha: baseSha,
      headResolvedSha: headSha,
      aheadCount: diffCommits.length,
      behindCount: behindCommits.length,
      addedFiles,
      modifiedFiles,
      removedFiles,
      changedFiles,
      files,
      commits: diffCommits,
    };
  }
}
