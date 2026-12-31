import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { OrganizationsService } from '../../organizations';
import {
  enqueueWorkerJobSchema,
  stripSensitiveKeys,
  WORKER_JOB_STATUSES,
  WORKER_NETWORK_POLICIES,
} from './orchestrator.schemas';
import type {
  WorkerJobListResponse,
  WorkerJobStatus,
  WorkerJobSummary,
  WorkerNetworkPolicy,
  WorkerQueueStats,
  WorkerResourceLimits,
} from './orchestrator.types';

interface WorkerJobRow {
  id: string;
  organization_id: string;
  created_by: string | null;
  kind: string;
  status: string;
  payload: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: string | null;
  resource_limits: Partial<WorkerResourceLimits> | null;
  network_policy: string;
  timeout_ms: number;
  worker_id: string | null;
  attempts: number;
  max_attempts: number;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toStatus(raw: string): WorkerJobStatus {
  if ((WORKER_JOB_STATUSES as readonly string[]).includes(raw)) {
    return raw as WorkerJobStatus;
  }
  return 'queued';
}

function toNetworkPolicy(raw: string): WorkerNetworkPolicy {
  if ((WORKER_NETWORK_POLICIES as readonly string[]).includes(raw)) {
    return raw as WorkerNetworkPolicy;
  }
  return 'none';
}

function toJobSummary(row: WorkerJobRow): WorkerJobSummary {
  const limits = row.resource_limits ?? {};
  return {
    jobId: row.id,
    id: row.id,
    organizationId: row.organization_id,
    createdBy: row.created_by,
    kind: row.kind,
    status: toStatus(row.status),
    payload: row.payload ?? {},
    result: row.result ?? null,
    error: row.error ?? null,
    resourceLimits: {
      memoryMb: Number(limits.memoryMb ?? 512),
      cpus: Number(limits.cpus ?? 1),
      pidsLimit: Number(limits.pidsLimit ?? 128),
    },
    networkPolicy: toNetworkPolicy(row.network_policy),
    timeoutMs: Number(row.timeout_ms),
    workerId: row.worker_id ?? null,
    attempts: Number(row.attempts ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    startedAt: toIsoString(row.started_at),
    finishedAt: toIsoString(row.finished_at),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

export type WorkerJobCompletionHook = (job: WorkerJobSummary) => Promise<void>;

@Injectable()
export class WorkerOrchestratorService {
  private readonly completionHooks: WorkerJobCompletionHook[] = [];

  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly organizationsService: OrganizationsService,
  ) {}

  registerCompletionHook(hook: WorkerJobCompletionHook): void {
    if (!this.completionHooks.includes(hook)) {
      this.completionHooks.push(hook);
    }
  }

  async enqueueJob(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<WorkerJobSummary> {
    const { organizationId, role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot enqueue worker execution jobs');
    }

    const parsed = enqueueWorkerJobSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid worker job payload',
        errors: details,
      });
    }

    const maxMemoryMb = this.config.get('WORKER_MEMORY_MB', { infer: true }) ?? 512;
    const maxTimeoutMs = this.config.get('WORKER_TIMEOUT_MS', { infer: true }) ?? 300000;

    const effectiveLimits: WorkerResourceLimits = {
      memoryMb: Math.min(parsed.data.resourceLimits.memoryMb, maxMemoryMb),
      cpus: parsed.data.resourceLimits.cpus,
      pidsLimit: parsed.data.resourceLimits.pidsLimit,
    };
    const effectiveTimeoutMs = Math.min(parsed.data.timeoutMs, maxTimeoutMs);
    const sanitizedPayload = stripSensitiveKeys(parsed.data.payload);

    const res = await this.database.query<WorkerJobRow>(
      `INSERT INTO worker_jobs (
         organization_id, created_by, kind, status, payload, resource_limits,
         network_policy, timeout_ms, max_attempts
       )
       VALUES ($1, $2, $3, 'queued', $4::jsonb, $5::jsonb, $6, $7, $8)
       RETURNING *`,
      [
        organizationId,
        actorUserId,
        parsed.data.kind,
        JSON.stringify(sanitizedPayload),
        JSON.stringify(effectiveLimits),
        parsed.data.networkPolicy,
        effectiveTimeoutMs,
        parsed.data.maxAttempts,
      ],
    );

    return toJobSummary(res.rows[0]);
  }

  async listJobs(actorUserId: string, rawOrgId: string): Promise<WorkerJobListResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );

    const res = await this.database.query<WorkerJobRow>(
      `SELECT *
       FROM worker_jobs
       WHERE organization_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [organizationId],
    );

    return {
      organizationId,
      jobs: res.rows.map(toJobSummary),
    };
  }

  async getJob(
    actorUserId: string,
    rawOrgId: string,
    rawJobId: string,
  ): Promise<WorkerJobSummary> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    const jobId = assertValidOrganizationId(rawJobId);

    const res = await this.database.query<WorkerJobRow>(
      `SELECT *
       FROM worker_jobs
       WHERE id = $1 AND organization_id = $2
       LIMIT 1`,
      [jobId, organizationId],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Worker job not found');
    }
    return toJobSummary(row);
  }

  async cancelJob(
    actorUserId: string,
    rawOrgId: string,
    rawJobId: string,
  ): Promise<WorkerJobSummary> {
    const { organizationId, role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot cancel worker execution jobs');
    }
    const jobId = assertValidOrganizationId(rawJobId);

    return this.database.withTransaction(async (client) => {
      const existing = await client.query<WorkerJobRow>(
        `SELECT * FROM worker_jobs WHERE id = $1 AND organization_id = $2 LIMIT 1`,
        [jobId, organizationId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundException('Worker job not found');
      }

      const status = toStatus(existing.rows[0].status);
      if (status !== 'queued' && status !== 'running') {
        throw new ConflictException(`Cannot cancel a job with status '${status}'`);
      }

      const updated = await client.query<WorkerJobRow>(
        `UPDATE worker_jobs
         SET status = 'cancelled', finished_at = NOW()
         WHERE id = $1 AND organization_id = $2
         RETURNING *`,
        [jobId, organizationId],
      );
      return toJobSummary(updated.rows[0]);
    });
  }

  async claimNextJob(workerId: string): Promise<WorkerJobSummary | null> {
    const trimmedWorkerId = workerId.trim();
    if (!trimmedWorkerId) {
      throw new BadRequestException('workerId is required');
    }

    const res = await this.database.query<WorkerJobRow>(
      `UPDATE worker_jobs
       SET status = 'running',
           worker_id = $1,
           attempts = attempts + 1,
           started_at = NOW()
       WHERE id = (
         SELECT id
         FROM worker_jobs
         WHERE status = 'queued'
         ORDER BY created_at ASC
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING *`,
      [trimmedWorkerId],
    );

    const row = res.rows[0];
    return row ? toJobSummary(row) : null;
  }

  async completeJob(
    jobId: string,
    workerId: string,
    outcome: {
      status: 'completed' | 'failed' | 'timeout';
      result?: Record<string, unknown>;
      error?: string;
    },
  ): Promise<WorkerJobSummary> {
    const validJobId = assertValidOrganizationId(jobId);
    const res = await this.database.query<WorkerJobRow>(
      `UPDATE worker_jobs
       SET status = $3,
           result = $4::jsonb,
           error = $5,
           finished_at = NOW()
       WHERE id = $1
         AND worker_id = $2
         AND status = 'running'
       RETURNING *`,
      [
        validJobId,
        workerId,
        outcome.status,
        outcome.result ? JSON.stringify(outcome.result) : null,
        outcome.error ?? null,
      ],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Running worker job not found for this worker');
    }
    const summary = toJobSummary(row);
    for (const hook of this.completionHooks) {
      await hook(summary);
    }
    return summary;
  }

  async getQueueStats(rawOrgId?: string): Promise<WorkerQueueStats> {
    const params: unknown[] = [];
    let where = '';
    if (rawOrgId) {
      const orgId = assertValidOrganizationId(rawOrgId);
      params.push(orgId);
      where = 'WHERE organization_id = $1';
    }

    const res = await this.database.query<{ status: string; count: string | number }>(
      `SELECT status, COUNT(*)::int AS count
       FROM worker_jobs
       ${where}
       GROUP BY status`,
      params,
    );

    const stats: WorkerQueueStats = {
      queued: 0,
      running: 0,
      completed: 0,
      failed: 0,
      timeout: 0,
      cancelled: 0,
    };
    for (const row of res.rows) {
      const key = toStatus(row.status);
      stats[key] = Number(row.count ?? 0);
    }
    return stats;
  }
}
