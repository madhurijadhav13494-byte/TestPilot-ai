import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { MetricsService } from '../common/monitoring';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import { defaultFrameworkAdapterRegistry } from './adapters';
import { createExecutionSchema } from './execution.schemas';
import {
  EXECUTION_STATUSES,
  type ExecutionEnvironmentId,
  type ExecutionEnvironmentSpec,
  type ExecutionListResponse,
  type ExecutionStackTrace,
  type ExecutionStatus,
  type ExecutionSummary,
  type ExecutionTestCaseResult,
  type TestExecutionResponse,
} from './execution.types';
import {
  WorkerOrchestratorService,
  type WorkerJobSummary,
  type WorkerNetworkPolicy,
  type WorkerResourceLimits,
} from './orchestrator';

export const EXECUTION_ENVIRONMENTS: readonly ExecutionEnvironmentSpec[] = [
  {
    id: 'python-3.12',
    language: 'python',
    displayName: 'Python 3.12 (pytest)',
    dockerfilePath: 'workers/environments/python/Dockerfile',
    frameworks: ['pytest', 'unittest'],
    defaultCommand: ['pytest', '-q'],
    resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
    networkPolicy: 'none',
    timeoutMs: 300_000,
  },
  {
    id: 'node-22',
    language: 'node',
    displayName: 'Node.js 22 (vitest/jest/playwright/node:test)',
    dockerfilePath: 'workers/environments/node/Dockerfile',
    frameworks: ['vitest', 'jest', 'playwright', 'node-test'],
    defaultCommand: ['npm', 'test'],
    resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
    networkPolicy: 'none',
    timeoutMs: 300_000,
  },
  {
    id: 'java-21',
    language: 'java',
    displayName: 'Java 21 (JUnit/Gradle/Maven)',
    dockerfilePath: 'workers/environments/java/Dockerfile',
    frameworks: ['junit', 'testng', 'gradle', 'maven'],
    defaultCommand: ['mvn', '-q', 'test'],
    resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
    networkPolicy: 'none',
    timeoutMs: 300_000,
  },
  {
    id: 'go-1.23',
    language: 'go',
    displayName: 'Go 1.23 (go test)',
    dockerfilePath: 'workers/environments/go/Dockerfile',
    frameworks: ['go-test'],
    defaultCommand: ['go', 'test', './...'],
    resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
    networkPolicy: 'none',
    timeoutMs: 300_000,
  },
];

export function selectExecutionEnvironment(
  rawLanguage?: string | null,
  rawFramework?: string | null,
): { spec: ExecutionEnvironmentSpec; framework: string; command: string[] } {
  const fw = (rawFramework ?? '').trim().toLowerCase();
  const adapter = defaultFrameworkAdapterRegistry.resolveAdapter(rawLanguage, rawFramework);
  const spec =
    EXECUTION_ENVIRONMENTS.find((env) => env.id === adapter.environmentId) ??
    EXECUTION_ENVIRONMENTS[1];
  const resolvedFramework =
    fw && adapter.matches(fw) ? adapter.id : fw || adapter.id || spec.frameworks[0];
  return {
    spec,
    framework: resolvedFramework,
    command: adapter.buildRunCommand([]),
  };
}

interface TestExecutionRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string | null;
  generation_id: string | null;
  worker_job_id: string | null;
  worker_id?: string | null;
  triggered_by: string | null;
  branch: string;
  commit_sha: string | null;
  pr_number?: number | null;
  language: string;
  framework: string;
  environment: string;
  dockerfile_path: string;
  status: string;
  test_targets: string[] | null;
  command: string[] | null;
  resource_limits: Partial<WorkerResourceLimits> | null;
  network_policy: string;
  timeout_ms: number;
  exit_code?: number | null;
  summary: Partial<ExecutionSummary> | null;
  test_results?: ExecutionTestCaseResult[] | null;
  logs: string[] | null;
  stack_traces?: ExecutionStackTrace[] | null;
  error: string | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toStatus(raw: string): ExecutionStatus {
  if ((EXECUTION_STATUSES as readonly string[]).includes(raw)) {
    return raw as ExecutionStatus;
  }
  return 'queued';
}

function toExecutionResponse(row: TestExecutionRow): TestExecutionResponse {
  const limits = row.resource_limits ?? {};
  const summary = row.summary ?? {};
  return {
    id: row.id,
    executionId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    generationId: row.generation_id,
    workerJobId: row.worker_job_id,
    workerId: row.worker_id ?? null,
    triggeredBy: row.triggered_by,
    branch: row.branch,
    commitSha: row.commit_sha,
    prNumber: row.pr_number ?? null,
    language: row.language,
    framework: row.framework,
    environment: row.environment as ExecutionEnvironmentId,
    dockerfilePath: row.dockerfile_path,
    status: toStatus(row.status),
    testTargets: Array.isArray(row.test_targets) ? row.test_targets : [],
    command: Array.isArray(row.command) ? row.command : [],
    resourceLimits: {
      memoryMb: Number(limits.memoryMb ?? 512),
      cpus: Number(limits.cpus ?? 1),
      pidsLimit: Number(limits.pidsLimit ?? 128),
    },
    networkPolicy: (row.network_policy as WorkerNetworkPolicy) || 'none',
    timeoutMs: Number(row.timeout_ms ?? 300_000),
    exitCode: typeof row.exit_code === 'number' ? row.exit_code : null,
    summary: {
      total: Number(summary.total ?? 0),
      passed: Number(summary.passed ?? 0),
      failed: Number(summary.failed ?? 0),
      skipped: Number(summary.skipped ?? 0),
      durationMs: Number(summary.durationMs ?? 0),
      coveragePercent:
        typeof summary.coveragePercent === 'number' ? summary.coveragePercent : null,
    },
    testResults: Array.isArray(row.test_results) ? row.test_results : [],
    logs: Array.isArray(row.logs) ? row.logs : [],
    stackTraces: Array.isArray(row.stack_traces) ? row.stack_traces : [],
    error: row.error ?? null,
    startedAt: toIso(row.started_at),
    finishedAt: toIso(row.finished_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class ExecutionService implements OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    private readonly workerOrchestrator: WorkerOrchestratorService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  onModuleInit(): void {
    this.workerOrchestrator.registerCompletionHook((job) => this.syncFromCompletedJob(job));
  }

  private async syncFromCompletedJob(job: WorkerJobSummary): Promise<void> {
    if (job.kind !== 'test-execution') return;
    const result = job.result ?? {};
    const summaryPayload = {
      total: Number(result.total ?? 0),
      passed: Number(result.passed ?? 0),
      failed: Number(result.failed ?? 0),
      skipped: Number(result.skipped ?? 0),
      durationMs: Number(result.durationMs ?? 0),
      coveragePercent:
        typeof result.coveragePercent === 'number' ? result.coveragePercent : null,
    };
    const logs = Array.isArray(result.logs)
      ? result.logs.filter((l): l is string => typeof l === 'string')
      : [];

    await this.database.query(
      `UPDATE test_executions
       SET status = $2,
           summary = $3::jsonb,
           logs = $4::jsonb,
           error = $5,
           finished_at = NOW()
       WHERE worker_job_id = $1`,
      [
        job.jobId,
        job.status,
        JSON.stringify(summaryPayload),
        JSON.stringify(logs),
        job.error ?? null,
      ],
    );

    await this.persistExecutionTelemetry({
      action: 'execution.completed',
      organizationId: job.organizationId,
      actorUserId: job.createdBy,
      resourceId: job.jobId,
      status:
        job.status === 'completed' ||
        job.status === 'failed' ||
        job.status === 'timeout' ||
        job.status === 'cancelled'
          ? job.status
          : 'error',
      durationMs: summaryPayload.durationMs,
      metadata: {
        workerId: job.workerId,
        total: summaryPayload.total,
        passed: summaryPayload.passed,
        failed: summaryPayload.failed,
      },
    });
  }

  private async persistExecutionTelemetry(input: {
    action: string;
    organizationId: string;
    actorUserId: string | null;
    resourceId: string;
    status: 'queued' | 'running' | 'completed' | 'failed' | 'timeout' | 'cancelled' | 'error';
    durationMs: number;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    if (!this.metrics) return;
    const record = this.metrics.recordTelemetryEvent({
      eventType: 'execution',
      action: input.action,
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      resourceId: input.resourceId,
      status: input.status,
      durationMs: input.durationMs,
      metadata: input.metadata,
    });
    try {
      await this.database.query(
        `INSERT INTO telemetry_events (
           trace_id, span_id, event_type, action, service,
           organization_id, actor_user_id, resource_id, status,
           duration_ms, metadata, retention_days, retention_until
         )
         VALUES ($1, $2, 'execution', $3, 'api', $4, $5, $6, $7, $8, $9::jsonb, $10, $11)`,
        [
          record.traceId,
          record.spanId,
          record.action,
          record.organizationId,
          record.actorUserId,
          record.resourceId,
          record.status,
          record.durationMs,
          JSON.stringify(record.metadata),
          record.retentionDays,
          record.retentionUntil,
        ],
      );
    } catch {
      // Non-fatal: in-memory metrics and structured logs still capture telemetry.
    }
  }

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      full_name: string;
      default_branch: string;
    }>(
      `SELECT id, organization_id, full_name, default_branch
       FROM repositories
       WHERE id = $1
       LIMIT 1`,
      [repositoryId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found');
    }
    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      repo.organization_id,
    );
    return { repo, role: membership.role };
  }

  async createExecution(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<TestExecutionResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot start test executions');
    }

    const parsed = createExecutionSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid execution request payload',
        errors: details,
      });
    }

    const input = parsed.data;
    let detectedLanguage = input.language ?? null;
    let detectedFramework = input.framework ?? null;
    let resolvedAnalysisId = input.analysisId ?? null;

    if (!detectedLanguage || !detectedFramework) {
      const analysisRes = await this.database.query<{
        id: string;
        conventions: { primaryLanguage?: string; primaryTestFramework?: string } | null;
      }>(
        resolvedAnalysisId
          ? `SELECT id, conventions FROM repository_analyses
             WHERE id = $1 AND repository_id = $2 AND organization_id = $3
             LIMIT 1`
          : `SELECT id, conventions FROM repository_analyses
             WHERE repository_id = $1 AND organization_id = $2
             ORDER BY created_at DESC
             LIMIT 1`,
        resolvedAnalysisId
          ? [resolvedAnalysisId, repo.id, repo.organization_id]
          : [repo.id, repo.organization_id],
      );
      const analysisRow = analysisRes.rows[0];
      if (resolvedAnalysisId && !analysisRow) {
        throw new NotFoundException('Referenced analysis not found for this repository');
      }
      if (analysisRow) {
        resolvedAnalysisId = analysisRow.id;
        detectedLanguage = detectedLanguage ?? analysisRow.conventions?.primaryLanguage ?? null;
        detectedFramework =
          detectedFramework ?? analysisRow.conventions?.primaryTestFramework ?? null;
      }
    }

    const { spec, framework, command: adapterCommand } = selectExecutionEnvironment(
      detectedLanguage,
      detectedFramework,
    );
    const branch = input.branch || repo.default_branch;
    const command =
      input.command && input.command.length > 0 ? input.command : adapterCommand;

    const workerJob = await this.workerOrchestrator.enqueueJob(actorUserId, repo.organization_id, {
      kind: 'test-execution',
      networkPolicy: input.networkPolicy,
      timeoutMs: input.timeoutMs,
      resourceLimits: input.resourceLimits,
      payload: {
        repositoryId: repo.id,
        fullName: repo.full_name,
        branch,
        commitSha: input.commitSha ?? null,
        environment: spec.id,
        dockerfilePath: spec.dockerfilePath,
        language: spec.language,
        framework,
        command,
        testTargets: input.testTargets,
        analysisId: resolvedAnalysisId,
        generationId: input.generationId ?? null,
      },
    });

    const initialSummary: ExecutionSummary = {
      total: input.testTargets.length,
      passed: 0,
      failed: 0,
      skipped: 0,
      durationMs: 0,
      coveragePercent: null,
    };

    const insertRes = await this.database.query<TestExecutionRow>(
      `INSERT INTO test_executions (
         organization_id, repository_id, analysis_id, generation_id, worker_job_id,
         triggered_by, branch, commit_sha, language, framework, environment, dockerfile_path,
         status, test_targets, command, resource_limits, network_policy, timeout_ms,
         summary, logs, pr_number
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10, $11, $12,
         'queued', $13::jsonb, $14::jsonb, $15::jsonb, $16, $17,
         $18::jsonb, $19::jsonb, $20
       )
       RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        resolvedAnalysisId,
        input.generationId ?? null,
        workerJob.jobId,
        actorUserId,
        branch,
        input.commitSha ?? null,
        spec.language,
        framework,
        spec.id,
        spec.dockerfilePath,
        JSON.stringify(input.testTargets),
        JSON.stringify(command),
        JSON.stringify(workerJob.resourceLimits),
        workerJob.networkPolicy,
        workerJob.timeoutMs,
        JSON.stringify(initialSummary),
        JSON.stringify([`Queued execution in ${spec.displayName} (${spec.dockerfilePath})`]),
        input.prNumber ?? null,
      ],
    );

    const createdRow = insertRes.rows[0];
    await this.database.query(
      `INSERT INTO execution_history (
         execution_id, organization_id, repository_id,
         event_type, status, actor_type, actor_id, message, payload
       )
       VALUES ($1, $2, $3, 'queued', 'queued', 'user', $4, $5, $6::jsonb)`,
      [
        createdRow.id,
        createdRow.organization_id,
        createdRow.repository_id,
        actorUserId,
        `Queued execution in ${spec.displayName} (${branch})`,
        JSON.stringify({
          environment: spec.id,
          framework,
          testTargetsCount: input.testTargets.length,
        }),
      ],
    );

    await this.persistExecutionTelemetry({
      action: 'execution.queued',
      organizationId: createdRow.organization_id,
      actorUserId,
      resourceId: createdRow.id,
      status: 'queued',
      durationMs: 0,
      metadata: {
        environment: spec.id,
        framework,
        workerJobId: workerJob.jobId,
        testTargetsCount: input.testTargets.length,
      },
    });

    return toExecutionResponse(createdRow);
  }

  async listExecutions(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<ExecutionListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<TestExecutionRow>(
      `SELECT *
       FROM test_executions
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      executions: res.rows.map(toExecutionResponse),
    };
  }

  async getExecution(
    actorUserId: string,
    rawExecutionId: string,
  ): Promise<TestExecutionResponse> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const res = await this.database.query<TestExecutionRow>(
      `SELECT *
       FROM test_executions
       WHERE id = $1
       LIMIT 1`,
      [executionId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Test execution not found');
    }
    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      row.organization_id,
    );
    return toExecutionResponse(row);
  }
}
