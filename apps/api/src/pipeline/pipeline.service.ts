import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  KnowledgeGraphService,
  runStaticAnalysis,
  type AnalysisFileInput,
  type AnalysisSummaryStats,
  type IdentifiedEndpoint,
  type ModuleDependencyEdge,
  type ParsedClass,
  type ParsedFunction,
} from '../analysis';
import type { EnvConfig } from '../common/config';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { selectExecutionEnvironment, type ExecutionSummary } from '../execution';
import {
  WorkerOrchestratorService,
  type WorkerJobSummary,
} from '../execution/orchestrator';
import {
  GithubChecksService,
  GithubWebhookService,
  type GithubWebhookEventContext,
} from '../github';
import { OrganizationsService } from '../organizations';
import { compareCommitToBase } from '../regression/diff';
import {
  mapChangedCodeToTests,
  type CandidateTestRecord,
  type GraphEdgeRecord,
  type GraphNodeRecord,
} from '../regression/mapping';
import { prioritizeImpactedTests } from '../regression/prioritize';
import {
  evaluateSecurityExecutionPolicy,
  type SecurityEnvironment,
  type SecurityExecutionPolicyDecision,
} from '../security/policy';
import { listPipelineRunsQuerySchema, triggerPipelineSchema } from './pipeline.schemas';
import type {
  PipelineEventType,
  PipelineHumanReviewGates,
  PipelineRunResponse,
  PipelineRunsListResponse,
  PipelineRunStatus,
  PipelineRunSummary,
  PipelineStageRecord,
  PipelineTriggerType,
} from './pipeline.types';

interface PipelineRunRow {
  id: string;
  organization_id: string;
  repository_id: string;
  event_id: string | null;
  delivery_id: string | null;
  trigger_type: string;
  event_type: string;
  branch: string;
  commit_sha: string | null;
  pr_number: number | null;
  environment: string;
  status: string;
  analysis_id: string | null;
  regression_selection_id: string | null;
  execution_id: string | null;
  pr_check_run_id: string | null;
  stages: PipelineStageRecord[] | null;
  safety_policy: SecurityExecutionPolicyDecision | null;
  human_review_gates: PipelineHumanReviewGates | null;
  summary: PipelineRunSummary | null;
  error: string | null;
  triggered_by: string | null;
  started_at: Date | string;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RepositoryRow {
  id: string;
  organization_id: string;
  full_name: string;
  default_branch: string;
}

interface AnalysisRow {
  id: string;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  dependencies: ModuleDependencyEdge[];
  conventions: { primaryLanguage?: string; primaryTestFramework?: string } | null;
}

interface BranchRow {
  name: string;
  head_sha: string | null;
}

interface CommitRow {
  sha: string;
  branch: string | null;
  message: string;
  added_files: string[];
  modified_files: string[];
  removed_files: string[];
  changed_files: string[];
  committed_at: Date | string | null;
}

interface CodeNodeRow {
  id: string;
  node_type: string;
  name: string;
  qualified_name: string;
  file_path: string;
}

interface CodeEdgeRow {
  source_node_id: string;
  target_node_id: string;
  edge_type: string;
}

interface SavedTestRow {
  id: string;
  category: string;
  title: string;
  file_path: string;
  target_symbol: string;
}

interface GenerationTestRow {
  generated_tests: Array<{
    id?: string;
    category?: string;
    title?: string;
    filePath?: string;
    targetSymbol?: string;
  }>;
}

interface ExecutionResultRow {
  test_results: Array<{
    name?: string;
    file?: string;
    status?: string;
  }>;
}

const DEFAULT_HUMAN_REVIEW_GATES: PipelineHumanReviewGates = {
  testSavingRequiresApproval: true,
  autoSavedTests: 0,
  repairRequiresApproval: true,
  autoAppliedRepairs: 0,
  note: 'Pipeline completes analysis, regression selection, execution, and PR checks automatically. Saving generated tests and applying test repairs still require human review.',
};

const VALID_HEX_SHA = /^[a-fA-F0-9]{7,64}$/;

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toPipelineRunResponse(row: PipelineRunRow): PipelineRunResponse {
  const status: PipelineRunStatus =
    row.status === 'queued' ||
    row.status === 'running' ||
    row.status === 'completed' ||
    row.status === 'failed' ||
    row.status === 'blocked'
      ? row.status
      : 'completed';
  const triggerType: PipelineTriggerType =
    row.trigger_type === 'ci_api' || row.trigger_type === 'manual' ? row.trigger_type : 'webhook';
  const eventType: PipelineEventType =
    row.event_type === 'pull_request' ||
    row.event_type === 'manual' ||
    row.event_type === 'ci_trigger'
      ? row.event_type
      : 'push';
  const environment: SecurityEnvironment =
    row.environment === 'local' ||
    row.environment === 'dev' ||
    row.environment === 'staging' ||
    row.environment === 'production'
      ? row.environment
      : 'ci';

  const safetyPolicy: SecurityExecutionPolicyDecision = row.safety_policy ?? {
    allowed: status !== 'blocked',
    environment,
    authorized: false,
    authorizedBy: null,
    destructiveTestingBlocked: false,
    safeMode: 'passive_static_only',
    reasons: [],
    targetHost: null,
    evaluatedAt: toIso(row.started_at) ?? new Date().toISOString(),
  };

  const summary: PipelineRunSummary = row.summary ?? {
    changedFilesCount: 0,
    selectedTestsCount: 0,
    fullSuiteCount: 0,
    estimatedSavingsPercent: 0,
    executionStatus: null,
    prCheckConclusion: null,
    commitStatusState: null,
    prCommentsEnabled: false,
    safeMode: safetyPolicy.safeMode,
    destructiveTestingBlocked: safetyPolicy.destructiveTestingBlocked,
  };

  return {
    id: row.id,
    pipelineRunId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    eventId: row.event_id,
    deliveryId: row.delivery_id,
    triggerType,
    eventType,
    branch: row.branch,
    commitSha: row.commit_sha,
    prNumber: row.pr_number !== null && row.pr_number !== undefined ? Number(row.pr_number) : null,
    environment,
    status,
    analysisId: row.analysis_id,
    regressionSelectionId: row.regression_selection_id,
    executionId: row.execution_id,
    prCheckRunId: row.pr_check_run_id,
    stages: Array.isArray(row.stages) ? row.stages : [],
    safetyPolicy,
    humanReviewGates: row.human_review_gates ?? DEFAULT_HUMAN_REVIEW_GATES,
    summary,
    error: row.error,
    triggeredBy: row.triggered_by,
    startedAt: toIso(row.started_at) ?? new Date().toISOString(),
    completedAt: toIso(row.completed_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

interface InternalExecutePipelineInput {
  repo: RepositoryRow;
  actorUserId: string | null;
  triggerType: PipelineTriggerType;
  eventType: PipelineEventType;
  eventId: string | null;
  deliveryId: string | null;
  branch: string;
  baseRef?: string;
  commitSha: string | null;
  prNumber: number | null;
  environment: SecurityEnvironment;
  targetUrl?: string;
  authorized: boolean;
  destructiveTestingRequested: boolean;
  allowedHosts?: string[];
  changedFiles: string[];
  files?: AnalysisFileInput[];
  mode: 'smart' | 'full';
}

@Injectable()
export class PipelineService implements OnModuleInit {
  private readonly logger = new Logger(PipelineService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly organizationsService: OrganizationsService,
    private readonly knowledgeGraphService: KnowledgeGraphService,
    private readonly workerOrchestrator: WorkerOrchestratorService,
    private readonly githubWebhookService: GithubWebhookService,
    private readonly githubChecksService: GithubChecksService,
  ) {}

  onModuleInit(): void {
    this.githubWebhookService.registerEventHook((context) =>
      this.handleGithubWebhookEvent(context),
    );
    this.workerOrchestrator.registerCompletionHook((job) =>
      this.handleWorkerJobCompleted(job),
    );
  }

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<RepositoryRow>(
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

  async handleGithubWebhookEvent(
    context: GithubWebhookEventContext,
  ): Promise<{ pipelineRunId: string; pipelineStatus: PipelineRunStatus } | void> {
    const repoRes = await this.database.query<RepositoryRow>(
      `SELECT id, organization_id, full_name, default_branch
       FROM repositories
       WHERE id = $1 AND organization_id = $2
       LIMIT 1`,
      [context.repositoryId, context.organizationId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      return;
    }

    const existingRes = await this.database.query<{ id: string; status: string }>(
      `SELECT id, status
       FROM pipeline_runs
       WHERE delivery_id = $1 AND repository_id = $2
       LIMIT 1`,
      [context.deliveryId, repo.id],
    );
    if (existingRes.rows.length > 0) {
      return {
        pipelineRunId: existingRes.rows[0].id,
        pipelineStatus: existingRes.rows[0].status as PipelineRunStatus,
      };
    }

    const branch = context.branch?.trim() || repo.default_branch || 'main';
    const isProductionBranch =
      branch.toLowerCase() === 'production' || branch.toLowerCase() === 'prod';

    const run = await this.executePipeline({
      repo,
      actorUserId: null,
      triggerType: 'webhook',
      eventType: context.eventType,
      eventId: context.eventId,
      deliveryId: context.deliveryId,
      branch,
      commitSha: context.commitSha,
      prNumber: context.prNumber,
      environment: isProductionBranch ? 'production' : 'ci',
      authorized: false,
      destructiveTestingRequested: false,
      changedFiles: context.changedFiles,
      mode: 'smart',
    });

    return {
      pipelineRunId: run.pipelineRunId,
      pipelineStatus: run.status,
    };
  }

  async triggerFromApi(
    actorUserId: string,
    rawInput: unknown,
    pathRepositoryId?: string,
  ): Promise<PipelineRunResponse> {
    const parsed = triggerPipelineSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid pipeline trigger payload',
        errors: details,
      });
    }

    const resolvedRepoId = pathRepositoryId ?? parsed.data.repositoryId;
    if (!resolvedRepoId) {
      throw new BadRequestException('repositoryId is required');
    }

    const { repo, role } = await this.getAccessibleRepo(actorUserId, resolvedRepoId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot trigger CI/CD quality pipelines');
    }

    const branch = parsed.data.branch || repo.default_branch || 'main';

    return this.executePipeline({
      repo,
      actorUserId,
      triggerType: pathRepositoryId ? 'manual' : 'ci_api',
      eventType: parsed.data.eventType,
      eventId: null,
      deliveryId: null,
      branch,
      baseRef: parsed.data.baseRef,
      commitSha: parsed.data.commitSha ?? null,
      prNumber: parsed.data.prNumber ?? null,
      environment: parsed.data.environment,
      targetUrl: parsed.data.targetUrl,
      authorized: parsed.data.authorized,
      destructiveTestingRequested: parsed.data.destructiveTestingRequested,
      allowedHosts: parsed.data.allowedHosts,
      changedFiles: parsed.data.changedFiles ?? [],
      files: parsed.data.files,
      mode: parsed.data.mode,
    });
  }

  async listPipelineRuns(
    actorUserId: string,
    rawRepositoryId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<PipelineRunsListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const parsed = listPipelineRunsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid pipeline runs query',
      });
    }

    const params: unknown[] = [repo.id, repo.organization_id];
    const conditions = ['repository_id = $1', 'organization_id = $2'];
    if (parsed.data.prNumber !== undefined) {
      params.push(parsed.data.prNumber);
      conditions.push(`pr_number = $${params.length}`);
    }
    if (parsed.data.status) {
      params.push(parsed.data.status);
      conditions.push(`status = $${params.length}`);
    }
    params.push(parsed.data.limit);

    const res = await this.database.query<PipelineRunRow>(
      `SELECT *
       FROM pipeline_runs
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params,
    );

    return {
      repositoryId: repo.id,
      pipelineRuns: res.rows.map(toPipelineRunResponse),
    };
  }

  async getPipelineRun(
    actorUserId: string,
    rawRepositoryId: string,
    rawRunId: string,
  ): Promise<PipelineRunResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const runId = assertValidOrganizationId(rawRunId);

    const res = await this.database.query<PipelineRunRow>(
      `SELECT *
       FROM pipeline_runs
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [runId, repo.id, repo.organization_id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Pipeline run not found');
    }
    return toPipelineRunResponse(row);
  }

  private async resolveFilesForPipeline(
    input: InternalExecutePipelineInput,
  ): Promise<AnalysisFileInput[]> {
    if (input.files && input.files.length > 0) {
      return input.files;
    }

    const fileSet = new Set<string>(
      input.changedFiles.map((f) => f.trim()).filter((f) => f.length > 0),
    );

    if (fileSet.size === 0) {
      const eventsRes = await this.database.query<{ changed_files: unknown }>(
        `SELECT changed_files
         FROM repository_events
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY received_at DESC
         LIMIT 25`,
        [input.repo.id, input.repo.organization_id],
      );
      for (const row of eventsRes.rows) {
        if (Array.isArray(row.changed_files)) {
          for (const item of row.changed_files) {
            if (typeof item === 'string' && item.trim()) {
              fileSet.add(item.trim());
            }
          }
        }
      }
    }

    if (fileSet.size === 0) {
      return [
        {
          path: 'src/index.ts',
          content: '// Pipeline baseline analysis snapshot\n',
        },
      ];
    }

    return Array.from(fileSet).map((path) => ({
      path,
      content: `// Indexed by pipeline for ${path}\n`,
    }));
  }

  private async resolveEffectivePrNumber(input: InternalExecutePipelineInput): Promise<number | null> {
    if (input.prNumber && input.prNumber > 0) {
      return input.prNumber;
    }

    const prRes = await this.database.query<{ pr_number: number }>(
      `SELECT pr_number
       FROM repository_events
       WHERE repository_id = $1
         AND organization_id = $2
         AND event_type = 'pull_request'
         AND branch = $3
         AND pr_number IS NOT NULL
         AND COALESCE(action, '') <> 'closed'
       ORDER BY received_at DESC
       LIMIT 1`,
      [input.repo.id, input.repo.organization_id, input.branch],
    );
    return prRes.rows[0]?.pr_number ?? null;
  }

  private async resolveEffectiveCommitSha(
    input: InternalExecutePipelineInput,
  ): Promise<string | null> {
    if (input.commitSha && VALID_HEX_SHA.test(input.commitSha)) {
      return input.commitSha;
    }

    const commitRes = await this.database.query<{ sha: string }>(
      `SELECT sha
       FROM repository_commits
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY committed_at DESC NULLS LAST, created_at DESC
       LIMIT 1`,
      [input.repo.id, input.repo.organization_id],
    );
    const sha = commitRes.rows[0]?.sha?.trim();
    if (sha && VALID_HEX_SHA.test(sha)) {
      return sha;
    }

    const eventRes = await this.database.query<{ commit_sha: string | null }>(
      `SELECT commit_sha
       FROM repository_events
       WHERE repository_id = $1 AND organization_id = $2 AND commit_sha IS NOT NULL
       ORDER BY received_at DESC
       LIMIT 1`,
      [input.repo.id, input.repo.organization_id],
    );
    const eventSha = eventRes.rows[0]?.commit_sha?.trim();
    if (eventSha && VALID_HEX_SHA.test(eventSha)) {
      return eventSha;
    }

    return null;
  }

  private async executePipeline(
    input: InternalExecutePipelineInput,
  ): Promise<PipelineRunResponse> {
    const startedAtIso = new Date().toISOString();
    const stages: PipelineStageRecord[] = [];

    // Stage 1: FR-046 safety & authorization policy gate
    const safetyPolicy = evaluateSecurityExecutionPolicy({
      environment: input.environment,
      targetUrl: input.targetUrl,
      destructiveTestingRequested: input.destructiveTestingRequested,
      authorized: input.authorized,
      authorizedBy: input.authorized ? input.actorUserId : null,
      allowedHosts: input.allowedHosts,
    });

    if (!safetyPolicy.allowed) {
      const blockedReason =
        safetyPolicy.reasons[0] ?? 'Blocked by FR-046 safety and authorization policy.';
      stages.push({
        name: 'safety_policy',
        status: 'blocked',
        message: blockedReason,
        resourceId: null,
        startedAt: startedAtIso,
        completedAt: new Date().toISOString(),
      });
      for (const skippedName of [
        'analysis',
        'regression_selection',
        'execution',
        'pr_check',
      ] as const) {
        stages.push({
          name: skippedName,
          status: 'skipped',
          message: 'Skipped because safety policy blocked pipeline execution.',
          resourceId: null,
          startedAt: startedAtIso,
          completedAt: new Date().toISOString(),
        });
      }

      const blockedSummary: PipelineRunSummary = {
        changedFilesCount: input.changedFiles.length,
        selectedTestsCount: 0,
        fullSuiteCount: 0,
        estimatedSavingsPercent: 0,
        executionStatus: null,
        prCheckConclusion: null,
        commitStatusState: null,
        prCommentsEnabled: false,
        safeMode: safetyPolicy.safeMode,
        destructiveTestingBlocked: safetyPolicy.destructiveTestingBlocked,
      };

      const blockedRes = await this.database.query<PipelineRunRow>(
        `INSERT INTO pipeline_runs (
           organization_id, repository_id, event_id, delivery_id,
           trigger_type, event_type, branch, commit_sha, pr_number,
           environment, status, stages, safety_policy, human_review_gates,
           summary, error, triggered_by, started_at, completed_at
         )
         VALUES (
           $1, $2, $3, $4,
           $5, $6, $7, $8, $9,
           $10, 'blocked', $11::jsonb, $12::jsonb, $13::jsonb,
           $14::jsonb, $15, $16, NOW(), NOW()
         )
         RETURNING *`,
        [
          input.repo.organization_id,
          input.repo.id,
          input.eventId,
          input.deliveryId,
          input.triggerType,
          input.eventType,
          input.branch,
          input.commitSha,
          input.prNumber,
          input.environment,
          JSON.stringify(stages),
          JSON.stringify(safetyPolicy),
          JSON.stringify(DEFAULT_HUMAN_REVIEW_GATES),
          JSON.stringify(blockedSummary),
          blockedReason,
          input.actorUserId,
        ],
      );

      return toPipelineRunResponse(blockedRes.rows[0]);
    }

    stages.push({
      name: 'safety_policy',
      status: 'completed',
      message: safetyPolicy.reasons[0] ?? `Approved in ${safetyPolicy.safeMode} mode.`,
      resourceId: null,
      startedAt: startedAtIso,
      completedAt: new Date().toISOString(),
    });

    const effectiveCommitSha = await this.resolveEffectiveCommitSha(input);
    const effectivePrNumber = await this.resolveEffectivePrNumber(input);
    const files = await this.resolveFilesForPipeline(input);
    const changedFilePaths = Array.from(
      new Set([
        ...input.changedFiles.map((f) => f.trim()).filter(Boolean),
        ...files.map((f) => f.path),
      ]),
    );

    const maxMemoryMb = this.config.get('WORKER_MEMORY_MB', { infer: true }) ?? 512;
    const maxTimeoutMs = this.config.get('WORKER_TIMEOUT_MS', { infer: true }) ?? 300_000;

    // Stage 2: Automated static code analysis & knowledge graph update
    const analysisStartedAt = new Date().toISOString();
    const analysisOutput = runStaticAnalysis(files);
    const analysisRecord = await this.database.withTransaction(async (client) => {
      const initialSummary: AnalysisSummaryStats = {
        filesAnalyzed: files.length,
        functionsCount: analysisOutput.functions.length,
        classesCount: analysisOutput.classes.length,
        importsCount: analysisOutput.imports.length,
        dependenciesCount: analysisOutput.dependencies.length,
        endpointsCount: analysisOutput.endpoints.length,
        modelsCount: analysisOutput.models.length,
        callEdgesCount: analysisOutput.callGraph.length,
        testFilesCount: analysisOutput.fileStructure.testFiles.length,
        nodesCount: 0,
        edgesCount: 0,
      };

      const insertRes = await client.query<AnalysisRow>(
        `INSERT INTO repository_analyses (
           organization_id, repository_id, requested_by, worker_job_id, branch, commit_sha,
           status, languages, frameworks, file_structure, functions, classes, imports, dependencies,
           call_graph, endpoints, models, complexity, conventions, summary, started_at, completed_at
         )
         VALUES (
           $1, $2, $3, NULL, $4, $5,
           'completed', $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb,
           $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, NOW(), NOW()
         )
         RETURNING id, functions, classes, endpoints, dependencies, conventions`,
        [
          input.repo.organization_id,
          input.repo.id,
          input.actorUserId,
          input.branch,
          effectiveCommitSha,
          JSON.stringify(analysisOutput.languages),
          JSON.stringify(analysisOutput.frameworks),
          JSON.stringify(analysisOutput.fileStructure),
          JSON.stringify(analysisOutput.functions),
          JSON.stringify(analysisOutput.classes),
          JSON.stringify(analysisOutput.imports),
          JSON.stringify(analysisOutput.dependencies),
          JSON.stringify(analysisOutput.callGraph),
          JSON.stringify(analysisOutput.endpoints),
          JSON.stringify(analysisOutput.models),
          JSON.stringify(analysisOutput.complexity),
          JSON.stringify(analysisOutput.conventions),
          JSON.stringify(initialSummary),
        ],
      );

      const analysisRow = insertRes.rows[0];
      const graphCounts = await this.knowledgeGraphService.persistGraph(client, {
        organizationId: input.repo.organization_id,
        repositoryId: input.repo.id,
        analysisId: analysisRow.id,
        filePaths: files.map((f) => f.path),
        functions: analysisOutput.functions,
        classes: analysisOutput.classes,
        endpoints: analysisOutput.endpoints,
        models: analysisOutput.models,
        dependencies: analysisOutput.dependencies,
        callGraph: analysisOutput.callGraph,
      });

      await client.query(
        `UPDATE repository_analyses
         SET summary = $2::jsonb
         WHERE id = $1`,
        [
          analysisRow.id,
          JSON.stringify({
            ...initialSummary,
            nodesCount: graphCounts.nodesCount,
            edgesCount: graphCounts.edgesCount,
          }),
        ],
      );

      return analysisRow;
    });

    stages.push({
      name: 'analysis',
      status: 'completed',
      message: `Analyzed ${files.length} file(s), detected ${analysisOutput.endpoints.length} endpoint(s) and ${analysisOutput.functions.length} function(s).`,
      resourceId: analysisRecord.id,
      startedAt: analysisStartedAt,
      completedAt: new Date().toISOString(),
    });

    // Stage 3: Smart regression selection against stored graph, tests, and recent failures
    const regressionStartedAt = new Date().toISOString();
    const baseRef = input.baseRef || input.repo.default_branch || 'main';
    const [branchesRes, commitsRes, nodesRes, edgesRes, execRes, savedRes, genRes] =
      await Promise.all([
        this.database.query<BranchRow>(
          `SELECT name, head_sha
           FROM repository_branches
           WHERE repository_id = $1 AND organization_id = $2`,
          [input.repo.id, input.repo.organization_id],
        ),
        this.database.query<CommitRow>(
          `SELECT sha, branch, message, added_files, modified_files, removed_files, changed_files, committed_at
           FROM repository_commits
           WHERE repository_id = $1 AND organization_id = $2
           ORDER BY committed_at DESC NULLS LAST, created_at DESC
           LIMIT 100`,
          [input.repo.id, input.repo.organization_id],
        ),
        this.database.query<CodeNodeRow>(
          `SELECT id, node_type, name, qualified_name, file_path
           FROM code_nodes
           WHERE analysis_id = $1 AND repository_id = $2 AND organization_id = $3`,
          [analysisRecord.id, input.repo.id, input.repo.organization_id],
        ),
        this.database.query<CodeEdgeRow>(
          `SELECT source_node_id, target_node_id, edge_type
           FROM code_edges
           WHERE analysis_id = $1 AND repository_id = $2 AND organization_id = $3`,
          [analysisRecord.id, input.repo.id, input.repo.organization_id],
        ),
        this.database.query<ExecutionResultRow>(
          `SELECT test_results
           FROM test_executions
           WHERE repository_id = $1 AND organization_id = $2 AND status = 'failed'
           ORDER BY created_at DESC
           LIMIT 10`,
          [input.repo.id, input.repo.organization_id],
        ),
        this.database.query<SavedTestRow>(
          `SELECT id, category, title, file_path, target_symbol
           FROM repository_saved_tests
           WHERE repository_id = $1 AND organization_id = $2
           ORDER BY created_at DESC
           LIMIT 200`,
          [input.repo.id, input.repo.organization_id],
        ),
        this.database.query<GenerationTestRow>(
          `SELECT generated_tests
           FROM test_generations
           WHERE repository_id = $1 AND organization_id = $2
           ORDER BY created_at DESC
           LIMIT 5`,
          [input.repo.id, input.repo.organization_id],
        ),
      ]);

    const branchByName = new Map(branchesRes.rows.map((b) => [b.name, b]));
    const failedTargets = new Set<string>();
    for (const row of execRes.rows) {
      if (!Array.isArray(row.test_results)) continue;
      for (const item of row.test_results) {
        if (item.status === 'failed' || item.status === 'error') {
          if (item.file) failedTargets.add(item.file.trim());
          if (item.name) failedTargets.add(item.name.trim());
        }
      }
    }

    const candidateTests: CandidateTestRecord[] = [];
    for (const row of savedRes.rows) {
      candidateTests.push({
        id: `saved-${row.id}`,
        target: row.file_path,
        name: row.title,
        category: row.category,
        sourceType: 'saved_test',
        tags: [row.target_symbol, row.category].filter(Boolean),
        previouslyFailed: failedTargets.has(row.file_path) || failedTargets.has(row.title),
      });
    }
    for (const row of genRes.rows) {
      if (!Array.isArray(row.generated_tests)) continue;
      for (const tc of row.generated_tests) {
        if (!tc.filePath) continue;
        candidateTests.push({
          id: `gen-${tc.id ?? tc.filePath}`,
          target: tc.filePath,
          name: tc.title ?? tc.filePath,
          category: tc.category ?? 'unit',
          sourceType: 'generated_test',
          tags: tc.targetSymbol ? [tc.targetSymbol] : [],
          previouslyFailed:
            failedTargets.has(tc.filePath) || (tc.title ? failedTargets.has(tc.title) : false),
        });
      }
    }

    const diff = compareCommitToBase({
      baseRef,
      headRef: input.branch,
      baseSha: branchByName.get(baseRef)?.head_sha ?? null,
      headSha: effectiveCommitSha ?? branchByName.get(input.branch)?.head_sha ?? null,
      commits: commitsRes.rows.map((c) => ({
        sha: c.sha,
        branch: c.branch,
        message: c.message,
        addedFiles: Array.isArray(c.added_files) ? c.added_files : [],
        modifiedFiles: Array.isArray(c.modified_files) ? c.modified_files : [],
        removedFiles: Array.isArray(c.removed_files) ? c.removed_files : [],
        changedFiles: Array.isArray(c.changed_files) ? c.changed_files : [],
        committedAt: toIso(c.committed_at),
      })),
      explicitChangedFiles: changedFilePaths,
      functions: analysisOutput.functions,
      classes: analysisOutput.classes,
      endpoints: analysisOutput.endpoints,
    });

    const graphNodes: GraphNodeRecord[] = nodesRes.rows.map((n) => ({
      id: n.id,
      nodeType: n.node_type,
      name: n.name,
      qualifiedName: n.qualified_name,
      filePath: n.file_path,
    }));
    const graphEdges: GraphEdgeRecord[] = edgesRes.rows.map((e) => ({
      sourceNodeId: e.source_node_id,
      targetNodeId: e.target_node_id,
      edgeType: e.edge_type,
    }));

    const mapping = mapChangedCodeToTests({
      changedFiles: diff.changedFilePaths,
      nodes: graphNodes,
      edges: graphEdges,
      dependencies: analysisOutput.dependencies,
      candidateTests,
    });

    const prioritization = prioritizeImpactedTests({
      changedFiles: diff.changedFilePaths,
      impactedFiles: mapping.impactedFiles.map((f) => f.filePath),
      impactedSymbols: [
        ...mapping.impactedSymbols,
        ...diff.changedFunctions.map((fn) => fn.name),
      ],
      impactedEndpoints: mapping.impactedEndpoints,
      candidates: mapping.allKnownTests.map((t) => ({
        id: t.id,
        target: t.target,
        name: t.name,
        category: t.category,
        sourceFile: t.sourceFile,
        tags: t.tags,
        previouslyFailed: t.previouslyFailed,
      })),
    });

    const mappedByTarget = new Map(mapping.mappedTests.map((m) => [m.target, m]));
    const metaByTarget = new Map(mapping.allKnownTests.map((t) => [t.target, t]));
    const fullSuiteTests = prioritization.prioritizedTests.map((pt) => {
      const mapped = mappedByTarget.get(pt.target);
      const meta = metaByTarget.get(pt.target);
      const isSelected =
        input.mode === 'full' ||
        Boolean(mapped) ||
        pt.priorityScore >= 35 ||
        Boolean(meta?.previouslyFailed);
      return {
        id: pt.id,
        target: pt.target,
        name: pt.name,
        category: pt.category,
        sourceType: meta?.sourceType ?? 'manual',
        sourceFile: meta?.sourceFile,
        selected: isSelected,
        selectionReason:
          mapped?.rationale ??
          (meta?.previouslyFailed
            ? 'Previously failed on a recent execution run.'
            : 'Selected by pipeline regression prioritization.'),
        dependencyPath: mapped?.dependencyPath ?? [],
        depth: mapped?.depth ?? null,
        priorityScore: pt.priorityScore,
        tier: pt.tier,
        rank: pt.rank,
        reasons: pt.reasons,
      };
    });

    let selectedTests =
      input.mode === 'full' ? fullSuiteTests : fullSuiteTests.filter((t) => t.selected);
    if (input.mode === 'smart' && selectedTests.length === 0 && fullSuiteTests.length > 0) {
      selectedTests = fullSuiteTests.slice(0, Math.min(3, fullSuiteTests.length)).map((t) => ({
        ...t,
        selected: true,
      }));
    }

    const fullSuiteCount = fullSuiteTests.length;
    const selectedTestsCount = selectedTests.length;
    const skippedTestsCount = Math.max(0, fullSuiteCount - selectedTestsCount);
    const estimatedSavingsPercent =
      fullSuiteCount > 0 ? Math.round((skippedTestsCount / fullSuiteCount) * 100) : 0;

    const regressionSummary = {
      changedFilesCount: diff.summary.totalChangedFiles,
      changedFunctionsCount: diff.summary.totalChangedFunctions,
      impactedFilesCount: mapping.impactedFiles.length,
      selectedTestsCount,
      fullSuiteCount,
      skippedTestsCount,
      estimatedSavingsPercent,
      detectedDomains: prioritization.detectedDomains,
    };

    const regressionRes = await this.database.query<{ id: string }>(
      `INSERT INTO regression_selections (
         organization_id, repository_id, analysis_id, requested_by, mode,
         base_ref, head_ref, changed_files, changed_functions, dependency_map,
         selected_tests, full_suite_tests, rationale, summary, prioritization
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8::jsonb, $9::jsonb, $10::jsonb,
         $11::jsonb, $12::jsonb, $13, $14::jsonb, $15::jsonb
       )
       RETURNING id`,
      [
        input.repo.organization_id,
        input.repo.id,
        analysisRecord.id,
        input.actorUserId,
        input.mode,
        baseRef,
        input.branch,
        JSON.stringify(diff.changedFiles),
        JSON.stringify(diff.changedFunctions),
        JSON.stringify({
          impactedFiles: mapping.impactedFiles,
          impactedEndpoints: mapping.impactedEndpoints,
          impactedSymbols: mapping.impactedSymbols,
          graphStats: mapping.graphStats,
        }),
        JSON.stringify(selectedTests),
        JSON.stringify(fullSuiteTests),
        `Pipeline ${input.mode} selection chose ${selectedTestsCount} of ${fullSuiteCount} test(s) for ${input.branch}.`,
        JSON.stringify(regressionSummary),
        JSON.stringify(prioritization),
      ],
    );
    const regressionSelectionId = regressionRes.rows[0].id;

    stages.push({
      name: 'regression_selection',
      status: 'completed',
      message: `Selected ${selectedTestsCount} of ${fullSuiteCount} test(s) (${estimatedSavingsPercent}% reduction).`,
      resourceId: regressionSelectionId,
      startedAt: regressionStartedAt,
      completedAt: new Date().toISOString(),
    });

    // Stage 4: Queue isolated worker job & test execution record
    const execStartedAt = new Date().toISOString();
    const { spec, framework, command } = selectExecutionEnvironment(
      analysisRecord.conventions?.primaryLanguage ?? null,
      analysisRecord.conventions?.primaryTestFramework ?? null,
    );
    const testTargets =
      selectedTests.length > 0
        ? selectedTests.map((t) => t.target)
        : changedFilePaths.length > 0
          ? changedFilePaths
          : ['default-suite'];
    const resourceLimits = {
      memoryMb: Math.min(spec.resourceLimits.memoryMb, maxMemoryMb),
      cpus: spec.resourceLimits.cpus,
      pidsLimit: spec.resourceLimits.pidsLimit,
    };

    const jobRes = await this.database.query<{ id: string }>(
      `INSERT INTO worker_jobs (
         organization_id, created_by, kind, status, payload, resource_limits,
         network_policy, timeout_ms, max_attempts
       )
       VALUES ($1, $2, 'test-execution', 'queued', $3::jsonb, $4::jsonb, 'none', $5, 3)
       RETURNING id`,
      [
        input.repo.organization_id,
        input.actorUserId,
        JSON.stringify({
          repositoryId: input.repo.id,
          fullName: input.repo.full_name,
          branch: input.branch,
          commitSha: effectiveCommitSha,
          headSha: effectiveCommitSha,
          prNumber: effectivePrNumber,
          analysisId: analysisRecord.id,
          regressionSelectionId,
          environment: spec.id,
          dockerfilePath: spec.dockerfilePath,
          language: spec.language,
          framework,
          command,
          testTargets,
          triggerType: input.triggerType,
          safeMode: safetyPolicy.safeMode,
          destructiveTestingBlocked: safetyPolicy.destructiveTestingBlocked,
        }),
        JSON.stringify(resourceLimits),
        Math.min(spec.timeoutMs, maxTimeoutMs),
      ],
    );
    const workerJobId = jobRes.rows[0].id;

    const initialExecSummary: ExecutionSummary = {
      total: testTargets.length,
      passed: 0,
      failed: 0,
      skipped: 0,
      durationMs: 0,
      coveragePercent: null,
    };

    const execInsertRes = await this.database.query<{ id: string }>(
      `INSERT INTO test_executions (
         organization_id, repository_id, analysis_id, generation_id, worker_job_id,
         triggered_by, branch, commit_sha, language, framework, environment, dockerfile_path,
         status, test_targets, command, resource_limits, network_policy, timeout_ms,
         summary, logs, pr_number
       )
       VALUES (
         $1, $2, $3, NULL, $4,
         $5, $6, $7, $8, $9, $10, $11,
         'queued', $12::jsonb, $13::jsonb, $14::jsonb, 'none', $15,
         $16::jsonb, $17::jsonb, $18
       )
       RETURNING id`,
      [
        input.repo.organization_id,
        input.repo.id,
        analysisRecord.id,
        workerJobId,
        input.actorUserId,
        input.branch,
        effectiveCommitSha,
        spec.language,
        framework,
        spec.id,
        spec.dockerfilePath,
        JSON.stringify(testTargets),
        JSON.stringify(command),
        JSON.stringify(resourceLimits),
        Math.min(spec.timeoutMs, maxTimeoutMs),
        JSON.stringify(initialExecSummary),
        JSON.stringify([
          `Pipeline queued ${testTargets.length} target(s) in ${spec.displayName} (safe mode: ${safetyPolicy.safeMode}).`,
        ]),
        effectivePrNumber,
      ],
    );
    const executionId = execInsertRes.rows[0].id;

    await this.database.query(
      `INSERT INTO execution_history (
         execution_id, organization_id, repository_id,
         event_type, status, actor_type, actor_id, message, payload
       )
       VALUES ($1, $2, $3, 'queued', 'queued', $4, $5, $6, $7::jsonb)`,
      [
        executionId,
        input.repo.organization_id,
        input.repo.id,
        input.actorUserId ? 'user' : 'system',
        input.actorUserId,
        `Pipeline automatically queued execution (${input.eventType} on ${input.branch})`,
        JSON.stringify({
          triggerType: input.triggerType,
          regressionSelectionId,
          workerJobId,
          testTargetsCount: testTargets.length,
        }),
      ],
    );

    stages.push({
      name: 'execution',
      status: 'queued',
      message: `Queued ${testTargets.length} regression target(s) in isolated ${spec.id} worker.`,
      resourceId: executionId,
      startedAt: execStartedAt,
      completedAt: null,
    });

    // Stage 5: Automated PR status / GitHub Checks update
    const prCheckStartedAt = new Date().toISOString();
    let prCheckRunId: string | null = null;
    let prCheckConclusion: string | null = null;
    let commitStatusState: string | null = null;
    let prCommentsEnabled = false;

    if (effectivePrNumber && effectiveCommitSha) {
      const checkRun = await this.githubChecksService.publishSystemPrCheck({
        repositoryId: input.repo.id,
        organizationId: input.repo.organization_id,
        repoFullName: input.repo.full_name,
        actorUserId: input.actorUserId,
        prNumber: effectivePrNumber,
        headSha: effectiveCommitSha,
        branch: input.branch,
        workerJobId,
        executionStatus: 'queued',
        testsPassed: 0,
        testsFailed: 0,
        testsSkipped: 0,
        durationMs: 0,
        summary: `Pipeline triggered automatically (${input.eventType}): analyzed ${files.length} file(s), selected ${selectedTestsCount} regression test(s), execution queued. Test saving and repairs require human review.`,
      });
      prCheckRunId = checkRun.id;
      prCheckConclusion = checkRun.conclusion;
      commitStatusState = checkRun.commitStatusState;
      prCommentsEnabled = checkRun.commentEnabled;

      stages.push({
        name: 'pr_check',
        status: 'completed',
        message: `Published PR #${effectivePrNumber} check (${checkRun.conclusion} / status: ${checkRun.commitStatusState}).`,
        resourceId: prCheckRunId,
        startedAt: prCheckStartedAt,
        completedAt: new Date().toISOString(),
      });
    } else {
      stages.push({
        name: 'pr_check',
        status: 'skipped',
        message: effectivePrNumber
          ? 'Commit SHA unavailable for GitHub Check status update.'
          : 'No pull request associated with this push event; PR check updates run automatically for pull requests.',
        resourceId: null,
        startedAt: prCheckStartedAt,
        completedAt: new Date().toISOString(),
      });
    }

    const summary: PipelineRunSummary = {
      changedFilesCount: diff.summary.totalChangedFiles,
      selectedTestsCount,
      fullSuiteCount,
      estimatedSavingsPercent,
      executionStatus: 'queued',
      prCheckConclusion,
      commitStatusState,
      prCommentsEnabled,
      safeMode: safetyPolicy.safeMode,
      destructiveTestingBlocked: safetyPolicy.destructiveTestingBlocked,
    };

    const insertRunRes = await this.database.query<PipelineRunRow>(
      `INSERT INTO pipeline_runs (
         organization_id, repository_id, event_id, delivery_id,
         trigger_type, event_type, branch, commit_sha, pr_number,
         environment, status, analysis_id, regression_selection_id,
         execution_id, pr_check_run_id, stages, safety_policy,
         human_review_gates, summary, error, triggered_by, started_at, completed_at
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8, $9,
         $10, 'completed', $11, $12,
         $13, $14, $15::jsonb, $16::jsonb,
         $17::jsonb, $18::jsonb, NULL, $19, NOW(), NOW()
       )
       RETURNING *`,
      [
        input.repo.organization_id,
        input.repo.id,
        input.eventId,
        input.deliveryId,
        input.triggerType,
        input.eventType,
        input.branch,
        effectiveCommitSha,
        effectivePrNumber,
        input.environment,
        analysisRecord.id,
        regressionSelectionId,
        executionId,
        prCheckRunId,
        JSON.stringify(stages),
        JSON.stringify(safetyPolicy),
        JSON.stringify(DEFAULT_HUMAN_REVIEW_GATES),
        JSON.stringify(summary),
        input.actorUserId,
      ],
    );

    return toPipelineRunResponse(insertRunRes.rows[0]);
  }

  async handleWorkerJobCompleted(job: WorkerJobSummary): Promise<void> {
    if (job.kind !== 'test-execution') return;

    const execRes = await this.database.query<{ id: string }>(
      `SELECT id
       FROM test_executions
       WHERE worker_job_id = $1
       LIMIT 1`,
      [job.jobId],
    );
    const executionId = execRes.rows[0]?.id;
    if (!executionId) return;

    const runRes = await this.database.query<PipelineRunRow>(
      `SELECT *
       FROM pipeline_runs
       WHERE execution_id = $1
       LIMIT 1`,
      [executionId],
    );
    const run = runRes.rows[0];
    if (!run) return;

    const latestCheckRes = await this.database.query<{
      id: string;
      conclusion: string;
      commit_status_state: string;
      comment_enabled: boolean;
    }>(
      `SELECT id, conclusion, commit_status_state, comment_enabled
       FROM pr_check_runs
       WHERE worker_job_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [job.jobId],
    );
    const latestCheck = latestCheckRes.rows[0] ?? null;

    const nowIso = new Date().toISOString();
    const updatedStages = (Array.isArray(run.stages) ? run.stages : []).map((stage) => {
      if (stage.name === 'execution') {
        return {
          ...stage,
          status: job.status === 'failed' || job.status === 'timeout' ? 'failed' : 'completed',
          message: `Worker execution finished with status '${job.status}'.`,
          completedAt: nowIso,
        };
      }
      if (stage.name === 'pr_check' && latestCheck) {
        return {
          ...stage,
          status: 'completed' as const,
          message: `Final PR check published (${latestCheck.conclusion} / status: ${latestCheck.commit_status_state}).`,
          resourceId: latestCheck.id,
          completedAt: nowIso,
        };
      }
      return stage;
    });

    const updatedSummary: PipelineRunSummary = {
      ...(run.summary ?? {
        changedFilesCount: 0,
        selectedTestsCount: 0,
        fullSuiteCount: 0,
        estimatedSavingsPercent: 0,
        executionStatus: null,
        prCheckConclusion: null,
        commitStatusState: null,
        prCommentsEnabled: false,
        safeMode: 'passive_static_only',
        destructiveTestingBlocked: false,
      }),
      executionStatus: job.status,
      ...(latestCheck
        ? {
            prCheckConclusion: latestCheck.conclusion,
            commitStatusState: latestCheck.commit_status_state,
            prCommentsEnabled: latestCheck.comment_enabled,
          }
        : {}),
    };

    const nextStatus: PipelineRunStatus =
      job.status === 'failed' || job.status === 'timeout' ? 'failed' : 'completed';

    await this.database.query(
      `UPDATE pipeline_runs
       SET status = $2,
           pr_check_run_id = COALESCE($3, pr_check_run_id),
           stages = $4::jsonb,
           summary = $5::jsonb,
           error = $6,
           completed_at = NOW()
       WHERE id = $1`,
      [
        run.id,
        nextStatus,
        latestCheck?.id ?? null,
        JSON.stringify(updatedStages),
        JSON.stringify(updatedSummary),
        job.error ?? null,
      ],
    );

    this.logger.log(
      `Updated pipeline run ${run.id} from completed worker job ${job.jobId} (status=${nextStatus})`,
    );
  }
}
