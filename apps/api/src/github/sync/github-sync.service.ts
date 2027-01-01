import { Injectable } from '@nestjs/common';
import { ENCRYPTION_ALGORITHM, encryptPayload } from '../../common/config/encryption.util';
import type { ReleasableClient } from '../../common/database';
import type { RepositoryEventType, SyncedCommitSummary } from '../github.types';

export interface ParsedWebhookEvent {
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
  repoFullName: string | null;
  githubRepoId: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function asString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      const rec = asRecord(item);
      if (rec && typeof rec.filename === 'string') return rec.filename.trim();
      return '';
    })
    .filter((item) => item.length > 0);
}

function normalizeEventType(rawEvent: string): RepositoryEventType {
  const normalized = rawEvent.trim().toLowerCase();
  if (
    normalized === 'push' ||
    normalized === 'pull_request' ||
    normalized === 'ping' ||
    normalized === 'installation' ||
    normalized === 'repository'
  ) {
    return normalized;
  }
  return 'other';
}

function stripBranchRef(rawRef: string | null): string | null {
  if (!rawRef) return null;
  if (rawRef.startsWith('refs/heads/')) return rawRef.slice('refs/heads/'.length);
  if (rawRef.startsWith('refs/tags/')) return rawRef.slice('refs/tags/'.length);
  return rawRef;
}

export function parseGithubWebhookPayload(
  rawEvent: string,
  rawPayload: unknown,
): ParsedWebhookEvent {
  const eventType = normalizeEventType(rawEvent);
  const payload = asRecord(rawPayload) ?? {};
  const repoObj = asRecord(payload.repository);
  const repoFullName = asString(repoObj?.full_name);
  const githubRepoId =
    repoObj?.id !== undefined && repoObj?.id !== null ? String(repoObj.id) : null;
  const action = asString(payload.action);

  if (eventType === 'push') {
    const branch = stripBranchRef(asString(payload.ref));
    const headCommit = asRecord(payload.head_commit);
    const pusher = asRecord(payload.pusher);
    const rawCommits = Array.isArray(payload.commits) ? payload.commits : [];

    const changedSet = new Set<string>();
    const commits: SyncedCommitSummary[] = [];

    for (const rawCommit of rawCommits) {
      const c = asRecord(rawCommit);
      if (!c) continue;
      const sha = asString(c.id) ?? asString(c.sha) ?? '';
      const message = asString(c.message) ?? '';
      const authorObj = asRecord(c.author);
      const author = asString(authorObj?.name) ?? asString(authorObj?.username);
      const timestamp = asString(c.timestamp);
      const added = asStringList(c.added);
      const modified = asStringList(c.modified);
      const removed = asStringList(c.removed);
      for (const file of [...added, ...modified, ...removed]) {
        changedSet.add(file);
      }
      commits.push({ sha, message, author, timestamp, added, modified, removed });
    }

    if (headCommit) {
      for (const file of [
        ...asStringList(headCommit.added),
        ...asStringList(headCommit.modified),
        ...asStringList(headCommit.removed),
      ]) {
        changedSet.add(file);
      }
    }

    const headAuthor = asRecord(headCommit?.author);
    const lastCommit = commits.length > 0 ? commits[commits.length - 1] : null;
    const commitSha = asString(payload.after) ?? asString(headCommit?.id) ?? lastCommit?.sha ?? null;
    const commitMessage = asString(headCommit?.message) ?? lastCommit?.message ?? null;
    const authorName =
      asString(headAuthor?.name) ?? asString(pusher?.name) ?? lastCommit?.author ?? null;

    return {
      eventType,
      action,
      branch,
      commitSha,
      commitMessage,
      authorName,
      prNumber: null,
      prTitle: null,
      changedFiles: Array.from(changedSet),
      commits,
      repoFullName,
      githubRepoId,
    };
  }

  if (eventType === 'pull_request') {
    const pr = asRecord(payload.pull_request);
    const head = asRecord(pr?.head);
    const user = asRecord(pr?.user);
    const prNumber =
      typeof pr?.number === 'number'
        ? pr.number
        : typeof payload.number === 'number'
          ? payload.number
          : null;
    const prTitle = asString(pr?.title);
    const branch = asString(head?.ref);
    const commitSha = asString(head?.sha);
    const authorName = asString(user?.login);
    const changedSet = new Set<string>([
      ...asStringList(pr?.changed_files_list),
      ...asStringList(pr?.files),
      ...asStringList(payload.changed_files),
    ]);

    return {
      eventType,
      action,
      branch,
      commitSha,
      commitMessage: prTitle,
      authorName,
      prNumber,
      prTitle,
      changedFiles: Array.from(changedSet),
      commits: commitSha
        ? [
            {
              sha: commitSha,
              message: prTitle ?? `Pull request #${prNumber ?? ''}`.trim(),
              author: authorName,
              timestamp: asString(pr?.updated_at) ?? asString(pr?.created_at),
              added: [],
              modified: Array.from(changedSet),
              removed: [],
            },
          ]
        : [],
      repoFullName,
      githubRepoId,
    };
  }

  return {
    eventType,
    action,
    branch: null,
    commitSha: null,
    commitMessage: asString(payload.zen),
    authorName: null,
    prNumber: null,
    prTitle: null,
    changedFiles: [],
    commits: [],
    repoFullName,
    githubRepoId,
  };
}

@Injectable()
export class GithubSyncService {
  async recordEventForRepository(
    client: ReleasableClient,
    deliveryId: string,
    parsed: ParsedWebhookEvent,
    rawPayload: unknown,
    encryptionKey?: string,
  ): Promise<{
    organizationId: string;
    repositoryId: string;
    eventId: string | null;
    encryptedAtRest: boolean;
  } | null> {
    if (!parsed.repoFullName && !parsed.githubRepoId) {
      return null;
    }

    const repoRes = await client.query<{ id: string; organization_id: string }>(
      `SELECT id, organization_id
       FROM repositories
       WHERE ($1::text IS NOT NULL AND LOWER(full_name) = LOWER($1::text))
          OR ($2::text IS NOT NULL AND github_repo_id = $2::text)
       ORDER BY created_at DESC
       LIMIT 1`,
      [parsed.repoFullName, parsed.githubRepoId],
    );

    const repo = repoRes.rows[0];
    if (!repo) {
      return null;
    }

    const serializedRawPayload = JSON.stringify(rawPayload ?? {});
    const encryptedAtRest = Boolean(encryptionKey && encryptionKey.trim().length >= 16);
    const payloadEncrypted = encryptedAtRest
      ? encryptPayload(serializedRawPayload, encryptionKey!)
      : null;
    // NFR-003: Avoid storing raw source code / commit payloads in plaintext when encrypted at rest.
    const storedPayloadJson = encryptedAtRest
      ? JSON.stringify({
          encrypted: true,
          algorithm: ENCRYPTION_ALGORITHM,
          eventType: parsed.eventType,
          repository: parsed.repoFullName,
        })
      : serializedRawPayload;

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO repository_events (
         organization_id,
         repository_id,
         delivery_id,
         event_type,
         action,
         branch,
         commit_sha,
         commit_message,
         author_name,
         pr_number,
         pr_title,
         changed_files,
         commits,
         payload,
         payload_encrypted
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15)
       ON CONFLICT (delivery_id, repository_id) DO NOTHING
       RETURNING id`,
      [
        repo.organization_id,
        repo.id,
        deliveryId,
        parsed.eventType,
        parsed.action,
        parsed.branch,
        parsed.commitSha,
        parsed.commitMessage,
        parsed.authorName,
        parsed.prNumber,
        parsed.prTitle,
        JSON.stringify(parsed.changedFiles),
        JSON.stringify(parsed.commits),
        storedPayloadJson,
        payloadEncrypted,
      ],
    );

    await client.query(
      `UPDATE repositories
       SET sync_status = 'synced',
           sync_error = NULL,
           last_synced_at = NOW()
       WHERE id = $1 AND organization_id = $2`,
      [repo.id, repo.organization_id],
    );

    return {
      organizationId: repo.organization_id,
      repositoryId: repo.id,
      eventId: inserted.rows[0]?.id ?? null,
      encryptedAtRest,
    };
  }
}
