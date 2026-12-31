import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { NotificationsService } from '../../reports/notifications';
import {
  ExecutionArtifactsService,
  type ExecutionArtifactResponse,
  type ExecutionHistoryEntryResponse,
  type StoreArtifactInput,
} from '../artifacts';
import {
  EXECUTION_STATUSES,
  type ExecutionEnvironmentId,
  type ExecutionHistoryEventType,
  type ExecutionStackTrace,
  type ExecutionStatus,
  type ExecutionSummary,
  type ExecutionTestCaseResult,
  type TestExecutionResponse,
} from '../execution.types';
import type { WorkerNetworkPolicy, WorkerResourceLimits } from '../orchestrator';
import { submitWorkerResultsSchema } from './worker-api.schemas';

interface TestExecutionRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string | null;
  generation_id: string | null;
  worker_job_id: string | null;
  worker_id: string | null;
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
  exit_code: number | null;
  summary: Partial<ExecutionSummary> | null;
  test_results: ExecutionTestCaseResult[] | null;
  logs: string[] | null;
  stack_traces: ExecutionStackTrace[] | null;
  error: string | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface SubmitWorkerResultsResponse {
  execution: TestExecutionResponse;
  artifacts: ExecutionArtifactResponse[];
  historyEvent: ExecutionHistoryEntryResponse;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toStatus(raw: string): ExecutionStatus {
  return (EXECUTION_STATUSES as readonly string[]).includes(raw)
    ? (raw as ExecutionStatus)
    : 'queued';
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

function historyEventForStatus(status: ExecutionStatus): ExecutionHistoryEventType {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'timeout':
      return 'timeout';
    case 'cancelled':
      return 'cancelled';
    case 'running':
      return 'started';
    default:
      return 'results_received';
  }
}

@Injectable()
export class WorkerApiService {
  constructor(
    private readonly database: DatabaseService,
    private readonly artifactsService: ExecutionArtifactsService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async submitExecutionResults(
    rawExecutionId: string,
    rawInput: unknown,
  ): Promise<SubmitWorkerResultsResponse> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const parsed = submitWorkerResultsSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid worker results payload',
        errors: details,
      });
    }

    const input = parsed.data;
    const existingRes = await this.database.query<TestExecutionRow>(
      `SELECT * FROM test_executions WHERE id = $1 LIMIT 1`,
      [executionId],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundException('Test execution not found');
    }

    const normalizedTestResults: ExecutionTestCaseResult[] = input.testResults.map((tr) => ({
      name: tr.name,
      file: tr.file ?? null,
      status: tr.status,
      durationMs: tr.durationMs,
      errorMessage: tr.errorMessage ?? null,
      stackTrace: tr.stackTrace ?? null,
    }));

    const normalizedStackTraces: ExecutionStackTrace[] = input.stackTraces.map((st) => ({
      testName: st.testName,
      message: st.message,
      file: st.file ?? null,
      line: st.line ?? null,
      column: st.column ?? null,
      raw: st.raw,
    }));

    // Auto-extract stack traces from failed testResults if not already explicitly provided
    for (const tr of normalizedTestResults) {
      if ((tr.status === 'failed' || tr.status === 'error') && tr.stackTrace) {
        const exists = normalizedStackTraces.some(
          (st) => st.testName === tr.name && st.raw === tr.stackTrace,
        );
        if (!exists) {
          normalizedStackTraces.push({
            testName: tr.name,
            message: tr.errorMessage ?? `Test failed: ${tr.name}`,
            file: tr.file,
            line: null,
            column: null,
            raw: tr.stackTrace,
          });
        }
      }
    }

    const mergedLogs = [
      ...(Array.isArray(existing.logs) ? existing.logs : []),
      ...input.logs,
    ].slice(-5000);

    const existingSummary = existing.summary ?? {};
    const computedSummary: ExecutionSummary = input.summary
      ? {
          total: input.summary.total,
          passed: input.summary.passed,
          failed: input.summary.failed,
          skipped: input.summary.skipped,
          durationMs: input.summary.durationMs,
          coveragePercent:
            typeof input.summary.coveragePercent === 'number'
              ? input.summary.coveragePercent
              : (existingSummary.coveragePercent ?? null),
        }
      : normalizedTestResults.length > 0
        ? {
            total: normalizedTestResults.length,
            passed: normalizedTestResults.filter((t) => t.status === 'passed').length,
            failed: normalizedTestResults.filter(
              (t) => t.status === 'failed' || t.status === 'error',
            ).length,
            skipped: normalizedTestResults.filter((t) => t.status === 'skipped').length,
            durationMs: normalizedTestResults.reduce((acc, t) => acc + t.durationMs, 0),
            coveragePercent: existingSummary.coveragePercent ?? null,
          }
        : {
            total: Number(existingSummary.total ?? 0),
            passed: Number(existingSummary.passed ?? 0),
            failed: Number(existingSummary.failed ?? 0),
            skipped: Number(existingSummary.skipped ?? 0),
            durationMs: Number(existingSummary.durationMs ?? 0),
            coveragePercent:
              typeof existingSummary.coveragePercent === 'number'
                ? existingSummary.coveragePercent
                : null,
          };

    const isTerminal =
      input.status === 'completed' ||
      input.status === 'failed' ||
      input.status === 'timeout' ||
      input.status === 'cancelled';

    const startedAt =
      input.startedAt ??
      (existing.started_at ? toIso(existing.started_at) : null) ??
      new Date().toISOString();
    const finishedAt = isTerminal
      ? (input.finishedAt ?? new Date().toISOString())
      : toIso(existing.finished_at);

    const updatedRes = await this.database.query<TestExecutionRow>(
      `UPDATE test_executions
       SET status = $2,
           worker_id = COALESCE($3, worker_id),
           exit_code = COALESCE($4, exit_code),
           summary = $5::jsonb,
           test_results = $6::jsonb,
           logs = $7::jsonb,
           stack_traces = $8::jsonb,
           error = $9,
           started_at = $10,
           finished_at = $11
       WHERE id = $1
       RETURNING *`,
      [
        executionId,
        input.status,
        input.workerId ?? null,
        input.exitCode ?? null,
        JSON.stringify(computedSummary),
        JSON.stringify(normalizedTestResults),
        JSON.stringify(mergedLogs),
        JSON.stringify(normalizedStackTraces),
        input.error ?? null,
        startedAt,
        finishedAt,
      ],
    );
    const updatedRow = updatedRes.rows[0];

    if (existing.worker_job_id && isTerminal) {
      await this.database.query(
        `UPDATE worker_jobs
         SET status = $2,
             worker_id = COALESCE($3, worker_id),
             result = $4::jsonb,
             error = $5,
             finished_at = $6
         WHERE id = $1 AND status IN ('queued', 'running')`,
        [
          existing.worker_job_id,
          input.status,
          input.workerId ?? null,
          JSON.stringify({
            ...computedSummary,
            exitCode: input.exitCode ?? null,
            stackTracesCount: normalizedStackTraces.length,
            artifactsCount: input.artifacts.length,
          }),
          input.error ?? null,
          finishedAt,
        ],
      );
    }

    const artifactInputs: StoreArtifactInput[] = input.artifacts.map((art) => ({
      executionId: updatedRow.id,
      organizationId: updatedRow.organization_id,
      repositoryId: updatedRow.repository_id,
      name: art.name,
      artifactType: art.artifactType,
      mimeType: art.mimeType,
      content: art.content,
      metadata: art.metadata,
    }));

    if (
      normalizedStackTraces.length > 0 &&
      !artifactInputs.some((a) => a.artifactType === 'stack_trace')
    ) {
      artifactInputs.push({
        executionId: updatedRow.id,
        organizationId: updatedRow.organization_id,
        repositoryId: updatedRow.repository_id,
        name: 'stack-traces.log',
        artifactType: 'stack_trace',
        mimeType: 'text/plain',
        content: normalizedStackTraces
          .map((st) => `[${st.testName}] ${st.message}\n${st.raw}`)
          .join('\n\n---\n\n'),
        metadata: { count: normalizedStackTraces.length },
      });
    }

    if (
      input.logs.length > 0 &&
      !artifactInputs.some((a) => a.artifactType === 'log')
    ) {
      artifactInputs.push({
        executionId: updatedRow.id,
        organizationId: updatedRow.organization_id,
        repositoryId: updatedRow.repository_id,
        name: 'execution.log',
        artifactType: 'log',
        mimeType: 'text/plain',
        content: mergedLogs.join('\n'),
        metadata: { lineCount: mergedLogs.length },
      });
    }

    const storedArtifacts =
      artifactInputs.length > 0
        ? await this.artifactsService.storeArtifactsBatch(artifactInputs)
        : [];

    const historyEvent = await this.artifactsService.recordHistoryEvent({
      executionId: updatedRow.id,
      organizationId: updatedRow.organization_id,
      repositoryId: updatedRow.repository_id,
      eventType: historyEventForStatus(input.status),
      status: input.status,
      actorType: 'worker',
      actorId: input.workerId ?? 'internal-worker',
      message: `Worker reported status '${input.status}': ${computedSummary.passed}/${computedSummary.total} passed, ${computedSummary.failed} failed, ${storedArtifacts.length} artifact(s) stored.`,
      payload: {
        summary: computedSummary,
        exitCode: input.exitCode ?? null,
        stackTracesCount: normalizedStackTraces.length,
        artifactsCount: storedArtifacts.length,
      },
    });

    if (this.notificationsService && isTerminal) {
      if (input.status === 'failed' || input.status === 'timeout') {
        try {
          await this.notificationsService.notifyExecutionFailed({
            organizationId: updatedRow.organization_id,
            repositoryId: updatedRow.repository_id,
            executionId: updatedRow.id,
            branch: updatedRow.branch,
            status: input.status,
            framework: updatedRow.framework,
            passed: computedSummary.passed,
            failed: computedSummary.failed,
            total: computedSummary.total,
            error: input.error ?? null,
          });
        } catch {
          // Do not fail worker results ingestion if notification dispatch errors
        }
      }
      if (updatedRow.pr_number) {
        try {
          await this.notificationsService.postPrSummaryForExecution({
            organizationId: updatedRow.organization_id,
            repositoryId: updatedRow.repository_id,
            executionId: updatedRow.id,
            prNumber: updatedRow.pr_number,
            headSha: updatedRow.commit_sha ?? 'HEAD',
            branch: updatedRow.branch,
            status: input.status,
            passed: computedSummary.passed,
            failed: computedSummary.failed,
            skipped: computedSummary.skipped,
            total: computedSummary.total,
            durationMs: computedSummary.durationMs,
            coveragePercent: computedSummary.coveragePercent,
          });
        } catch {
          // Do not fail worker results ingestion if PR summary dispatch errors
        }
      }
    }

    return {
      execution: toExecutionResponse(updatedRow),
      artifacts: storedArtifacts,
      historyEvent,
    };
  }
}
