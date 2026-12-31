import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { OrganizationsService } from '../../organizations';
import {
  EXECUTION_ACTOR_TYPES,
  EXECUTION_ARTIFACT_TYPES,
  EXECUTION_HISTORY_EVENT_TYPES,
  EXECUTION_STATUSES,
  type ExecutionActorType,
  type ExecutionArtifactType,
  type ExecutionHistoryEventType,
  type ExecutionStatus,
} from '../execution.types';
import type {
  ExecutionArtifactListResponse,
  ExecutionArtifactResponse,
  ExecutionHistoryEntryResponse,
  ExecutionHistoryListResponse,
  RecordHistoryInput,
  StoreArtifactInput,
} from './artifacts.types';

const MAX_INLINE_CONTENT_BYTES = 128 * 1024;

interface ExecutionArtifactRow {
  id: string;
  execution_id: string;
  organization_id: string;
  repository_id: string;
  name: string;
  artifact_type: string;
  mime_type: string;
  size_bytes: number;
  storage_key: string | null;
  content_text: string | null;
  metadata: Record<string, unknown> | null;
  created_at: Date | string;
}

interface ExecutionHistoryRow {
  id: string;
  execution_id: string;
  organization_id: string;
  repository_id: string;
  event_type: string;
  status: string;
  actor_type: string;
  actor_id: string | null;
  message: string;
  payload: Record<string, unknown> | null;
  created_at: Date | string;
}

function toIso(value: Date | string | null): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : String(value);
}

function sanitizeFileSegment(raw: string): string {
  const base = basename(raw.trim().replace(/\\/g, '/'));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || 'artifact.txt').slice(0, 120);
}

function defaultMimeType(artifactType: ExecutionArtifactType): string {
  switch (artifactType) {
    case 'junit':
      return 'application/xml';
    case 'coverage':
    case 'report':
    case 'trace':
      return 'application/json';
    case 'screenshot':
      return 'image/png';
    case 'log':
    case 'stack_trace':
    default:
      return 'text/plain';
  }
}

function toArtifactType(raw: string): ExecutionArtifactType {
  return (EXECUTION_ARTIFACT_TYPES as readonly string[]).includes(raw)
    ? (raw as ExecutionArtifactType)
    : 'other';
}

function toHistoryEventType(raw: string): ExecutionHistoryEventType {
  return (EXECUTION_HISTORY_EVENT_TYPES as readonly string[]).includes(raw)
    ? (raw as ExecutionHistoryEventType)
    : 'results_received';
}

function toStatus(raw: string): ExecutionStatus {
  return (EXECUTION_STATUSES as readonly string[]).includes(raw)
    ? (raw as ExecutionStatus)
    : 'queued';
}

function toActorType(raw: string): ExecutionActorType {
  return (EXECUTION_ACTOR_TYPES as readonly string[]).includes(raw)
    ? (raw as ExecutionActorType)
    : 'system';
}

function toArtifactResponse(row: ExecutionArtifactRow): ExecutionArtifactResponse {
  return {
    id: row.id,
    artifactId: row.id,
    executionId: row.execution_id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    name: row.name,
    artifactType: toArtifactType(row.artifact_type),
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes ?? 0),
    storageKey: row.storage_key ?? null,
    contentText: row.content_text ?? null,
    metadata: row.metadata ?? {},
    createdAt: toIso(row.created_at),
  };
}

function toHistoryResponse(row: ExecutionHistoryRow): ExecutionHistoryEntryResponse {
  return {
    id: row.id,
    historyId: row.id,
    executionId: row.execution_id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    eventType: toHistoryEventType(row.event_type),
    status: toStatus(row.status),
    actorType: toActorType(row.actor_type),
    actorId: row.actor_id ?? null,
    message: row.message,
    payload: row.payload ?? {},
    createdAt: toIso(row.created_at),
  };
}

@Injectable()
export class ExecutionArtifactsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly organizationsService: OrganizationsService,
  ) {}

  private resolveArtifactsRoot(): string {
    const raw = this.config.get('ARTIFACTS_DIR', { infer: true }) || './artifacts';
    return resolve(raw);
  }

  private resolveStoragePath(storageKey: string): string | null {
    const root = this.resolveArtifactsRoot();
    const candidate = resolve(root, storageKey);
    if (candidate === root || !candidate.startsWith(`${root}${sep}`)) {
      return null;
    }
    return candidate;
  }

  private async getAccessibleExecution(actorUserId: string, rawExecutionId: string) {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const res = await this.database.query<{
      id: string;
      organization_id: string;
      repository_id: string;
    }>(
      `SELECT id, organization_id, repository_id
       FROM test_executions
       WHERE id = $1
       LIMIT 1`,
      [executionId],
    );
    const execution = res.rows[0];
    if (!execution) {
      throw new NotFoundException('Test execution not found');
    }
    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      execution.organization_id,
    );
    return execution;
  }

  async storeArtifact(input: StoreArtifactInput): Promise<ExecutionArtifactResponse> {
    const safeName = sanitizeFileSegment(input.name);
    const mimeType = input.mimeType?.trim() || defaultMimeType(input.artifactType);
    const contentBuffer = Buffer.from(input.content, 'utf8');
    const sizeBytes = contentBuffer.byteLength;
    const inlineContent =
      sizeBytes <= MAX_INLINE_CONTENT_BYTES ? input.content : input.content.slice(0, MAX_INLINE_CONTENT_BYTES);

    const storageKey = join(
      'executions',
      sanitizeFileSegment(input.organizationId),
      sanitizeFileSegment(input.executionId),
      `${Date.now()}-${safeName}`,
    ).replace(/\\/g, '/');

    let persistedStorageKey: string | null = null;
    const diskPath = this.resolveStoragePath(storageKey);
    if (diskPath) {
      try {
        await mkdir(resolve(diskPath, '..'), { recursive: true });
        await writeFile(diskPath, contentBuffer);
        persistedStorageKey = storageKey;
      } catch {
        // Keep DB inline content persisted even if filesystem storage is read-only in constrained environments.
        persistedStorageKey = null;
      }
    }

    const res = await this.database.query<ExecutionArtifactRow>(
      `INSERT INTO execution_artifacts (
         execution_id, organization_id, repository_id,
         name, artifact_type, mime_type, size_bytes,
         storage_key, content_text, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       RETURNING *`,
      [
        input.executionId,
        input.organizationId,
        input.repositoryId,
        input.name.trim().slice(0, 255) || safeName,
        input.artifactType,
        mimeType,
        sizeBytes,
        persistedStorageKey,
        inlineContent,
        JSON.stringify(input.metadata ?? {}),
      ],
    );

    return toArtifactResponse(res.rows[0]);
  }

  async storeArtifactsBatch(inputs: StoreArtifactInput[]): Promise<ExecutionArtifactResponse[]> {
    const stored: ExecutionArtifactResponse[] = [];
    for (const input of inputs) {
      stored.push(await this.storeArtifact(input));
    }
    return stored;
  }

  async recordHistoryEvent(input: RecordHistoryInput): Promise<ExecutionHistoryEntryResponse> {
    const res = await this.database.query<ExecutionHistoryRow>(
      `INSERT INTO execution_history (
         execution_id, organization_id, repository_id,
         event_type, status, actor_type, actor_id, message, payload
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       RETURNING *`,
      [
        input.executionId,
        input.organizationId,
        input.repositoryId,
        input.eventType,
        input.status,
        input.actorType,
        input.actorId ?? null,
        input.message,
        JSON.stringify(input.payload ?? {}),
      ],
    );
    return toHistoryResponse(res.rows[0]);
  }

  async listArtifacts(
    actorUserId: string,
    rawExecutionId: string,
  ): Promise<ExecutionArtifactListResponse> {
    const execution = await this.getAccessibleExecution(actorUserId, rawExecutionId);
    const res = await this.database.query<ExecutionArtifactRow>(
      `SELECT *
       FROM execution_artifacts
       WHERE execution_id = $1 AND organization_id = $2
       ORDER BY created_at ASC`,
      [execution.id, execution.organization_id],
    );
    return {
      executionId: execution.id,
      artifacts: res.rows.map(toArtifactResponse),
    };
  }

  async getArtifact(
    actorUserId: string,
    rawExecutionId: string,
    rawArtifactId: string,
  ): Promise<ExecutionArtifactResponse> {
    const execution = await this.getAccessibleExecution(actorUserId, rawExecutionId);
    const artifactId = assertValidOrganizationId(rawArtifactId);
    const res = await this.database.query<ExecutionArtifactRow>(
      `SELECT *
       FROM execution_artifacts
       WHERE id = $1 AND execution_id = $2 AND organization_id = $3
       LIMIT 1`,
      [artifactId, execution.id, execution.organization_id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Execution artifact not found');
    }

    const mapped = toArtifactResponse(row);
    if (!mapped.contentText && mapped.storageKey) {
      const diskPath = this.resolveStoragePath(mapped.storageKey);
      if (diskPath) {
        try {
          mapped.contentText = await readFile(diskPath, 'utf8');
        } catch {
          // Leave contentText null if file is missing.
        }
      }
    }
    return mapped;
  }

  async listHistory(
    actorUserId: string,
    rawExecutionId: string,
  ): Promise<ExecutionHistoryListResponse> {
    const execution = await this.getAccessibleExecution(actorUserId, rawExecutionId);
    const res = await this.database.query<ExecutionHistoryRow>(
      `SELECT *
       FROM execution_history
       WHERE execution_id = $1 AND organization_id = $2
       ORDER BY created_at ASC`,
      [execution.id, execution.organization_id],
    );
    return {
      executionId: execution.id,
      history: res.rows.map(toHistoryResponse),
    };
  }
}
