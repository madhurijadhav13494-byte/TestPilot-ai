import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { KnowledgeGraphService } from '../analysis';
import type { EnvConfig } from '../common/config';
import type { DatabaseService, ReleasableClient } from '../common/database';
import type { WorkerJobSummary, WorkerOrchestratorService } from '../execution/orchestrator';
import {
  GithubChecksService,
  GithubSyncService,
  GithubWebhookService,
  computeGithubWebhookSignature,
} from '../github';
import { OrganizationsService } from '../organizations';
import { PipelineService } from './pipeline.service';

const ORG_A_ID = '11111111-1111-4111-8111-111111111111';
const ORG_B_ID = '22222222-2222-4222-8222-222222222222';
const REPO_A_ID = '33333333-3333-4333-8333-333333333301';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const WEBHOOK_SECRET = 'test-pipeline-webhook-secret-12345';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakePipelineDb() {
  let seq = 1;
  const members = [
    { organization_id: ORG_A_ID, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A_ID, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B_ID, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const repositories = [
    {
      id: REPO_A_ID,
      organization_id: ORG_A_ID,
      full_name: 'acme/checkout-service',
      default_branch: 'main',
      github_repo_id: '9001',
    },
  ];
  const orgGithubSettings = [
    {
      organization_id: ORG_A_ID,
      pr_status_checks_enabled: true,
      pr_comments_enabled: true,
      check_name: 'TesyPilot Pipeline Gate',
      updated_by: USER_ADMIN_A,
      updated_at: new Date(),
    },
  ];
  const branches = [
    { repository_id: REPO_A_ID, organization_id: ORG_A_ID, name: 'main', head_sha: '1111aaa' },
    { repository_id: REPO_A_ID, organization_id: ORG_A_ID, name: 'feat/pay', head_sha: '2222bbb' },
  ];
  const commits = [
    {
      sha: '2222bbb',
      branch: 'feat/pay',
      message: 'update payment controller',
      added_files: ['src/payment.spec.ts'],
      modified_files: ['src/payment.controller.ts'],
      removed_files: [],
      changed_files: ['src/payment.controller.ts', 'src/payment.spec.ts'],
      committed_at: new Date('2026-12-20T10:00:00Z'),
    },
  ];
  const savedTests = [
    {
      id: 'saved-0001',
      repository_id: REPO_A_ID,
      organization_id: ORG_A_ID,
      category: 'api',
      title: 'handles valid payment charge',
      file_path: 'src/payment.spec.ts',
      target_symbol: 'chargePayment',
    },
    {
      id: 'saved-0002',
      repository_id: REPO_A_ID,
      organization_id: ORG_A_ID,
      category: 'unit',
      title: 'renders billing footer',
      file_path: 'src/footer.spec.ts',
      target_symbol: 'BillingFooter',
    },
  ];
  const pastExecutions: Array<Record<string, unknown>> = [
    {
      id: 'exec-old-1',
      repository_id: REPO_A_ID,
      organization_id: ORG_A_ID,
      status: 'failed',
      worker_job_id: 'job-old-1',
      test_results: [{ name: 'handles valid payment charge', file: 'src/payment.spec.ts', status: 'failed' }],
    },
  ];
  const analyses: Array<Record<string, unknown>> = [];
  const regressionSelections: Array<Record<string, unknown>> = [];
  const workerJobs: Array<Record<string, unknown>> = [];
  const executionHistory: Array<Record<string, unknown>> = [];
  const prCheckRuns: Array<Record<string, unknown>> = [];
  const pipelineRuns: Array<Record<string, unknown>> = [];
  const repositoryEvents: Array<Record<string, unknown>> = [];
  const webhookDeliveries: Array<Record<string, unknown>> = [];
  const autoSavedTestsWrites: number[] = [];
  const repairWrites: number[] = [];

  const nextUuid = () =>
    `77777777-7777-4777-8777-${String(seq++).padStart(12, '0')}`;

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.includes('INSERT INTO repository_saved_tests')) {
      autoSavedTestsWrites.push(1);
      return makeResult<T>([]);
    }
    if (sql.includes('UPDATE repair_proposals') || sql.includes('INSERT INTO repair_approvals')) {
      repairWrites.push(1);
      return makeResult<T>([]);
    }

    if (sql.includes('FROM organization_members') && sql.includes('role')) {
      const [orgId, userId] = params as [string, string];
      const member = members.find((m) => m.organization_id === orgId && m.user_id === userId);
      return makeResult<T>((member ? [{ role: member.role }] : []) as T[]);
    }

    if (sql.includes('FROM repositories') && sql.includes('WHERE id = $1')) {
      const repoId = params[0];
      const orgFilter = params.length > 1 ? params[1] : undefined;
      const found = repositories.filter(
        (r) => r.id === repoId && (!orgFilter || r.organization_id === orgFilter),
      );
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.includes('FROM repositories') && sql.includes('LOWER(full_name)')) {
      const [fullName, ghId] = params as [string | null, string | null];
      const found = repositories.filter(
        (r) =>
          (fullName && r.full_name.toLowerCase() === fullName.toLowerCase()) ||
          (ghId && r.github_repo_id === ghId),
      );
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.includes('FROM webhook_deliveries') && sql.startsWith('SELECT')) {
      const found = webhookDeliveries.filter((d) => d.delivery_id === params[0]);
      return makeResult<T>(found as T[]);
    }

    if (sql.startsWith('INSERT INTO webhook_deliveries')) {
      webhookDeliveries.push({
        delivery_id: params[0],
        event_type: params[1],
        organization_id: params[2],
        repository_id: params[3],
        status: params[4],
        payload_hash: params[5],
      });
      return makeResult<T>([]);
    }

    if (sql.startsWith('INSERT INTO repository_events')) {
      const id = nextUuid();
      repositoryEvents.push({
        id,
        organization_id: params[0],
        repository_id: params[1],
        delivery_id: params[2],
        event_type: params[3],
        action: params[4],
        branch: params[5],
        commit_sha: params[6],
        commit_message: params[7],
        author_name: params[8],
        pr_number: params[9],
        pr_title: params[10],
        changed_files: JSON.parse(String(params[11] ?? '[]')),
      });
      return makeResult<T>([{ id }] as T[]);
    }

    if (sql.startsWith('SELECT pr_number FROM repository_events')) {
      const [repoId, orgId, branch] = params as [string, string, string];
      const found = repositoryEvents.find(
        (ev) =>
          ev.repository_id === repoId &&
          ev.organization_id === orgId &&
          ev.event_type === 'pull_request' &&
          ev.branch === branch &&
          ev.pr_number,
      );
      return makeResult<T>((found ? [{ pr_number: found.pr_number }] : []) as T[]);
    }

    if (sql.startsWith('SELECT changed_files FROM repository_events')) {
      const found = repositoryEvents.filter(
        (ev) => ev.repository_id === params[0] && ev.organization_id === params[1],
      );
      return makeResult<T>(found as T[]);
    }

    if (sql.startsWith('SELECT sha FROM repository_commits')) {
      return makeResult<T>([{ sha: commits[0].sha }] as T[]);
    }

    if (sql.startsWith('SELECT commit_sha FROM repository_events')) {
      const found = repositoryEvents.filter((ev) => ev.commit_sha);
      return makeResult<T>(found as T[]);
    }

    if (sql.includes('FROM organization_github_settings')) {
      const found = orgGithubSettings.filter((s) => s.organization_id === params[0]);
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.includes('FROM repository_branches')) {
      return makeResult<T>(branches as unknown as T[]);
    }

    if (sql.includes('FROM repository_commits')) {
      return makeResult<T>(commits as unknown as T[]);
    }

    if (sql.includes('FROM code_nodes') || sql.includes('FROM code_edges')) {
      return makeResult<T>([]);
    }

    if (sql.includes('FROM repository_saved_tests')) {
      return makeResult<T>(savedTests as unknown as T[]);
    }

    if (sql.includes('FROM test_generations')) {
      return makeResult<T>([]);
    }

    if (sql.includes('FROM test_executions') && sql.includes("status = 'failed'")) {
      return makeResult<T>(
        pastExecutions.filter((e) => e.status === 'failed') as unknown as T[],
      );
    }

    if (sql.startsWith('INSERT INTO repository_analyses')) {
      const id = nextUuid();
      const row = {
        id,
        organization_id: params[0],
        repository_id: params[1],
        requested_by: params[2],
        branch: params[3],
        commit_sha: params[4],
        functions: JSON.parse(String(params[8] ?? '[]')),
        classes: JSON.parse(String(params[9] ?? '[]')),
        endpoints: JSON.parse(String(params[12] ?? '[]')),
        dependencies: JSON.parse(String(params[11] ?? '[]')),
        conventions: JSON.parse(String(params[15] ?? '{}')),
        summary: JSON.parse(String(params[16] ?? '{}')),
      };
      analyses.push(row);
      return makeResult<T>([row] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE repository_analyses')) {
      const found = analyses.find((a) => a.id === params[0]);
      if (found) found.summary = JSON.parse(String(params[1] ?? '{}'));
      return makeResult<T>((found ? [found] : []) as T[]);
    }

    if (sql.startsWith('INSERT INTO regression_selections')) {
      const id = nextUuid();
      regressionSelections.push({
        id,
        organization_id: params[0],
        repository_id: params[1],
        analysis_id: params[2],
        mode: params[4],
        selected_tests: JSON.parse(String(params[10] ?? '[]')),
        summary: JSON.parse(String(params[13] ?? '{}')),
      });
      return makeResult<T>([{ id }] as T[]);
    }

    if (sql.startsWith('INSERT INTO worker_jobs')) {
      const id = nextUuid();
      workerJobs.push({
        id,
        organization_id: params[0],
        created_by: params[1],
        kind: 'test-execution',
        status: 'queued',
        payload: JSON.parse(String(params[2] ?? '{}')),
      });
      return makeResult<T>([{ id }] as T[]);
    }

    if (sql.startsWith('INSERT INTO test_executions')) {
      const id = nextUuid();
      pastExecutions.push({
        id,
        organization_id: params[0],
        repository_id: params[1],
        analysis_id: params[2],
        worker_job_id: params[3],
        triggered_by: params[4],
        branch: params[5],
        commit_sha: params[6],
        status: 'queued',
        test_targets: JSON.parse(String(params[11] ?? '[]')),
        pr_number: params[16],
      });
      return makeResult<T>([{ id }] as T[]);
    }

    if (sql.startsWith('SELECT id FROM test_executions WHERE worker_job_id = $1')) {
      const found = pastExecutions.find((e) => e.worker_job_id === params[0]);
      return makeResult<T>((found ? [{ id: found.id }] : []) as T[]);
    }

    if (sql.startsWith('INSERT INTO execution_history')) {
      executionHistory.push({
        execution_id: params[0],
        actor_type: params[3],
        message: params[5],
      });
      return makeResult<T>([]);
    }

    if (sql.startsWith('INSERT INTO pr_check_runs')) {
      const id = nextUuid();
      const row = {
        id,
        organization_id: params[0],
        repository_id: params[1],
        worker_job_id: params[2],
        triggered_by: params[3],
        pr_number: params[4],
        head_sha: params[5],
        branch: params[6],
        check_name: params[7],
        execution_status: params[8],
        conclusion: params[9],
        commit_status_state: params[10],
        tests_passed: params[11],
        tests_failed: params[12],
        tests_skipped: params[13],
        tests_total: params[14],
        duration_ms: params[15],
        coverage_percent: params[16],
        summary: params[17],
        details_url: params[18],
        github_check_run_id: params[19],
        status_delivery_mode: params[20],
        status_delivery_state: params[21],
        status_delivery_error: params[22],
        comment_enabled: params[23],
        comment_posted: params[24],
        github_comment_id: params[25],
        comment_body: params[26],
        comment_delivery_state: params[27],
        comment_delivery_error: params[28],
        completed_at: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      };
      prCheckRuns.push(row);
      return makeResult<T>([row] as unknown as T[]);
    }

    if (sql.includes('FROM pr_check_runs') && sql.includes('WHERE worker_job_id = $1')) {
      const found = prCheckRuns
        .filter((c) => c.worker_job_id === params[0])
        .slice(-1);
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.includes('FROM pipeline_runs') && sql.includes('delivery_id = $1')) {
      const found = pipelineRuns.filter(
        (r) => r.delivery_id === params[0] && r.repository_id === params[1],
      );
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.includes('FROM pipeline_runs') && sql.includes('execution_id = $1')) {
      const found = pipelineRuns.filter((r) => r.execution_id === params[0]);
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO pipeline_runs')) {
      const id = nextUuid();
      const isBlocked = sql.includes("'blocked'");
      const row = isBlocked
        ? {
            id,
            organization_id: params[0],
            repository_id: params[1],
            event_id: params[2],
            delivery_id: params[3],
            trigger_type: params[4],
            event_type: params[5],
            branch: params[6],
            commit_sha: params[7],
            pr_number: params[8],
            environment: params[9],
            status: 'blocked',
            analysis_id: null,
            regression_selection_id: null,
            execution_id: null,
            pr_check_run_id: null,
            stages: JSON.parse(String(params[10] ?? '[]')),
            safety_policy: JSON.parse(String(params[11] ?? '{}')),
            human_review_gates: JSON.parse(String(params[12] ?? '{}')),
            summary: JSON.parse(String(params[13] ?? '{}')),
            error: params[14],
            triggered_by: params[15],
            started_at: new Date(),
            completed_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
          }
        : {
            id,
            organization_id: params[0],
            repository_id: params[1],
            event_id: params[2],
            delivery_id: params[3],
            trigger_type: params[4],
            event_type: params[5],
            branch: params[6],
            commit_sha: params[7],
            pr_number: params[8],
            environment: params[9],
            status: 'completed',
            analysis_id: params[10],
            regression_selection_id: params[11],
            execution_id: params[12],
            pr_check_run_id: params[13],
            stages: JSON.parse(String(params[14] ?? '[]')),
            safety_policy: JSON.parse(String(params[15] ?? '{}')),
            human_review_gates: JSON.parse(String(params[16] ?? '{}')),
            summary: JSON.parse(String(params[17] ?? '{}')),
            error: null,
            triggered_by: params[18],
            started_at: new Date(),
            completed_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
          };
      pipelineRuns.push(row);
      return makeResult<T>([row] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE pipeline_runs')) {
      const found = pipelineRuns.find((r) => r.id === params[0]);
      if (found) {
        found.status = params[1];
        if (params[2]) found.pr_check_run_id = params[2];
        found.stages = JSON.parse(String(params[3] ?? '[]'));
        found.summary = JSON.parse(String(params[4] ?? '{}'));
        found.error = params[5];
        found.completed_at = new Date();
      }
      return makeResult<T>([]);
    }

    if (sql.includes('FROM pipeline_runs') && sql.includes('WHERE id = $1')) {
      const found = pipelineRuns.filter(
        (r) =>
          r.id === params[0] && r.repository_id === params[1] && r.organization_id === params[2],
      );
      return makeResult<T>(found as unknown as T[]);
    }

    if (sql.includes('FROM pipeline_runs')) {
      const found = pipelineRuns
        .filter((r) => r.repository_id === params[0] && r.organization_id === params[1])
        .reverse();
      return makeResult<T>(found as unknown as T[]);
    }

    return makeResult<T>([]);
  };

  const client = { query, release: () => undefined } as unknown as ReleasableClient;
  const service = {
    query,
    withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
  } as unknown as DatabaseService;

  return {
    service,
    analyses,
    regressionSelections,
    workerJobs,
    pastExecutions,
    executionHistory,
    prCheckRuns,
    pipelineRuns,
    autoSavedTestsWrites,
    repairWrites,
  };
}

function buildTestHarness() {
  const db = createFakePipelineDb();
  const configValues: Record<string, unknown> = {
    GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
    GITHUB_TOKEN: undefined,
    GITHUB_API_URL: 'https://api.github.com',
    WORKER_MEMORY_MB: 512,
    WORKER_TIMEOUT_MS: 300_000,
  };
  const config = {
    get: (key: string) => configValues[key],
  } as unknown as ConfigService<EnvConfig, true>;

  const orgs = new OrganizationsService(db.service);
  const completionHooks: Array<(job: WorkerJobSummary) => Promise<void>> = [];
  const workerOrchestrator = {
    registerCompletionHook: (hook: (job: WorkerJobSummary) => Promise<void>) => {
      completionHooks.push(hook);
    },
  } as unknown as WorkerOrchestratorService;

  const knowledgeGraph = {
    persistGraph: async () => ({ nodesCount: 3, edgesCount: 2 }),
  } as unknown as KnowledgeGraphService;

  const syncService = new GithubSyncService();
  const webhookService = new GithubWebhookService(db.service, config, syncService);
  const checksService = new GithubChecksService(db.service, config, orgs, workerOrchestrator);
  checksService.onModuleInit();

  const pipelineService = new PipelineService(
    db.service,
    config,
    orgs,
    knowledgeGraph,
    workerOrchestrator,
    webhookService,
    checksService,
  );
  pipelineService.onModuleInit();

  return {
    db,
    orgs,
    webhookService,
    checksService,
    pipelineService,
    fireWorkerCompletion: async (job: WorkerJobSummary) => {
      for (const hook of completionHooks) {
        await hook(job);
      }
    },
  };
}

describe('PipelineService (Story 10.1, FR-046)', () => {
  it('automatically triggers analysis, regression selection, execution, and PR checks on PR webhook without auto-saving tests or repairs', async () => {
    const { db, webhookService, pipelineService, fireWorkerCompletion } = buildTestHarness();

    const payload = {
      action: 'opened',
      number: 42,
      repository: { id: 9001, full_name: 'acme/checkout-service' },
      pull_request: {
        number: 42,
        title: 'Add payment idempotency',
        head: { ref: 'feat/pay', sha: '2222bbb3333ccc' },
        user: { login: 'octocat' },
        changed_files_list: ['src/payment.controller.ts'],
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const signature = computeGithubWebhookSignature(rawBody, WEBHOOK_SECRET);

    const whResult = await webhookService.handleWebhook(rawBody, payload, {
      eventType: 'pull_request',
      deliveryId: 'delivery-pr-42',
      signature256: signature,
    });

    expect(whResult.status).toBe('processed');
    expect(whResult.pipelineRunId).toBeTruthy();
    expect(whResult.pipelineStatus).toBe('completed');

    // Analysis, regression selection, worker job, execution, and PR check all created automatically
    expect(db.analyses).toHaveLength(1);
    expect(db.regressionSelections).toHaveLength(1);
    expect(db.workerJobs).toHaveLength(1);
    expect(db.prCheckRuns).toHaveLength(1);
    expect(db.prCheckRuns[0].pr_number).toBe(42);
    expect(db.prCheckRuns[0].commit_status_state).toBe('pending');
    expect(db.prCheckRuns[0].comment_enabled).toBe(true);

    // Human review gates enforced strictly
    expect(db.autoSavedTestsWrites).toHaveLength(0);
    expect(db.repairWrites).toHaveLength(0);
    const run = await pipelineService.getPipelineRun(
      USER_ADMIN_A,
      REPO_A_ID,
      whResult.pipelineRunId!,
    );
    expect(run.humanReviewGates.testSavingRequiresApproval).toBe(true);
    expect(run.humanReviewGates.autoSavedTests).toBe(0);
    expect(run.humanReviewGates.repairRequiresApproval).toBe(true);
    expect(run.humanReviewGates.autoAppliedRepairs).toBe(0);
    expect(run.summary.selectedTestsCount).toBeGreaterThan(0);

    // Duplicate delivery does NOT re-run pipeline
    const dupResult = await webhookService.handleWebhook(rawBody, payload, {
      eventType: 'pull_request',
      deliveryId: 'delivery-pr-42',
      signature256: signature,
    });
    expect(dupResult.duplicate).toBe(true);
    expect(db.pipelineRuns).toHaveLength(1);

    // Worker completion automatically publishes final PR check and updates pipeline run
    const job = db.workerJobs[0];
    await fireWorkerCompletion({
      jobId: String(job.id),
      id: String(job.id),
      organizationId: ORG_A_ID,
      createdBy: null,
      kind: 'test-execution',
      status: 'completed',
      payload: job.payload as Record<string, unknown>,
      result: { testsPassed: 5, testsFailed: 0, testsSkipped: 0, durationMs: 1200 },
      error: null,
      resourceLimits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
      networkPolicy: 'none',
      timeoutMs: 300_000,
      workerId: 'worker-1',
      attempts: 1,
      maxAttempts: 3,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const completedRun = await pipelineService.getPipelineRun(USER_ADMIN_A, REPO_A_ID, run.id);
    expect(completedRun.summary.executionStatus).toBe('completed');
    expect(completedRun.summary.prCheckConclusion).toBe('success');
    expect(completedRun.summary.commitStatusState).toBe('success');
    expect(db.prCheckRuns).toHaveLength(2);
    expect(db.prCheckRuns[1].conclusion).toBe('success');
  });

  it('triggers via CI API with realistic stored data and enforces RBAC and tenant isolation', async () => {
    const { pipelineService } = buildTestHarness();

    // Viewer cannot trigger
    await expect(
      pipelineService.triggerFromApi(USER_VIEWER_A, {
        repositoryId: REPO_A_ID,
        branch: 'feat/pay',
        prNumber: 99,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Cross-org outsider gets 404
    await expect(
      pipelineService.triggerFromApi(USER_ADMIN_B, {
        repositoryId: REPO_A_ID,
        branch: 'feat/pay',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Admin triggers pipeline on realistic stored repo/tests/failures
    const run = await pipelineService.triggerFromApi(USER_ADMIN_A, {
      repositoryId: REPO_A_ID,
      branch: 'feat/pay',
      commitSha: '2222bbb3333ccc',
      prNumber: 99,
      changedFiles: ['src/payment.controller.ts'],
      files: [
        {
          path: 'src/payment.controller.ts',
          content:
            'import { Controller, Post } from "@nestjs/common"; @Controller("payments") export class PaymentController { @Post() chargePayment() { return true; } }',
        },
      ],
    });

    expect(run.status).toBe('completed');
    expect(run.triggerType).toBe('ci_api');
    expect(run.analysisId).toBeTruthy();
    expect(run.regressionSelectionId).toBeTruthy();
    expect(run.executionId).toBeTruthy();
    expect(run.prCheckRunId).toBeTruthy();
    expect(run.safetyPolicy.safeMode).toBe('passive_static_only');
    expect(run.humanReviewGates.autoSavedTests).toBe(0);
    expect(run.humanReviewGates.autoAppliedRepairs).toBe(0);

    // Cross-org list denied
    await expect(
      pipelineService.listPipelineRuns(USER_ADMIN_B, REPO_A_ID),
    ).rejects.toBeInstanceOf(NotFoundException);

    const list = await pipelineService.listPipelineRuns(USER_ADMIN_A, REPO_A_ID);
    expect(list.pipelineRuns).toHaveLength(1);
  });

  it('blocks destructive security testing against production systems (FR-046)', async () => {
    const { db, pipelineService } = buildTestHarness();

    const blockedRun = await pipelineService.triggerFromApi(USER_ADMIN_A, {
      repositoryId: REPO_A_ID,
      branch: 'production',
      environment: 'production',
      destructiveTestingRequested: true,
    });

    expect(blockedRun.status).toBe('blocked');
    expect(blockedRun.safetyPolicy.allowed).toBe(false);
    expect(blockedRun.safetyPolicy.destructiveTestingBlocked).toBe(true);
    expect(blockedRun.analysisId).toBeNull();
    expect(blockedRun.executionId).toBeNull();
    expect(db.workerJobs).toHaveLength(0);
    expect(db.analyses).toHaveLength(0);
  });
});
