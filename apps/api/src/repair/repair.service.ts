import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import type {
  ExecutionStackTrace,
  ExecutionTestCaseResult,
} from '../execution/execution.types';
import { OrganizationsService } from '../organizations';
import { analyzeTestFailure } from './analysis';
import { generateUnifiedReviewPatch } from './approval/patch-generator';
import { RepairApprovalService } from './approval/repair-approval.service';
import { classifyTestFailure } from './classification';
import { approveRepairSchema, createRepairSchema, rejectRepairSchema } from './repair.schemas';
import {
  REPAIR_CLASSIFICATIONS,
  REPAIR_STATUSES,
  type IncorrectAssumption,
  type RepairClassification,
  type RepairDiagnosis,
  type RepairEvidenceItem,
  type RepairStatus,
  type TestRepairListResponse,
  type TestRepairResponse,
} from './repair.types';

interface ExecutionRepairLookupRow {
  id: string;
  organization_id: string;
  repository_id: string;
  branch: string;
  framework: string;
  status: string;
  error: string | null;
  logs: string[] | null;
  test_results: ExecutionTestCaseResult[] | null;
  stack_traces: ExecutionStackTrace[] | null;
}

interface ArtifactContextRow {
  name: string;
  artifact_type: string;
  content_text: string | null;
}

interface CodeNodeContextRow {
  node_type: string;
  name: string;
  qualified_name: string;
  file_path: string;
  line_start: number | null;
  line_end: number | null;
  language: string | null;
}

interface TestRepairRow {
  id: string;
  organization_id: string;
  repository_id: string;
  execution_id: string;
  approval_proposal_id: string | null;
  rerun_execution_id?: string | null;
  relevant_tests?: string[] | null;
  created_by: string | null;
  decided_by: string | null;
  test_id: string;
  test_name: string;
  file_path: string;
  line_number: number | null;
  classification: string;
  confidence: string | number;
  status: string;
  merge_status: string;
  auto_merge: boolean;
  diagnosis: RepairDiagnosis;
  evidence: RepairEvidenceItem[];
  incorrect_assumptions: IncorrectAssumption[];
  original_content: string;
  proposed_content: string;
  patch_diff: string;
  decision_note: string | null;
  decided_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function slugifyId(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toClassification(value: string): RepairClassification {
  return (REPAIR_CLASSIFICATIONS as readonly string[]).includes(value)
    ? (value as RepairClassification)
    : 'bug';
}

function toStatus(value: string): RepairStatus {
  return (REPAIR_STATUSES as readonly string[]).includes(value)
    ? (value as RepairStatus)
    : 'proposed';
}

function toResponse(
  row: TestRepairRow,
  overrides?: { rerunExecutionId?: string | null; relevantTests?: string[] },
): TestRepairResponse {
  const defaultRelevantTests =
    row.file_path && row.file_path !== 'unknown' ? [row.file_path] : [row.test_name];
  const relevantTests =
    overrides?.relevantTests && overrides.relevantTests.length > 0
      ? overrides.relevantTests
      : Array.isArray(row.relevant_tests) && row.relevant_tests.length > 0
        ? row.relevant_tests
        : defaultRelevantTests;

  return {
    id: row.id,
    repairId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    executionId: row.execution_id,
    approvalProposalId: row.approval_proposal_id,
    rerunExecutionId:
      overrides?.rerunExecutionId !== undefined
        ? overrides.rerunExecutionId
        : (row.rerun_execution_id ?? null),
    relevantTests,
    createdBy: row.created_by,
    decidedBy: row.decided_by,
    testId: row.test_id,
    testName: row.test_name,
    filePath: row.file_path,
    lineNumber: row.line_number,
    classification: toClassification(row.classification),
    confidence: Number(row.confidence),
    status: toStatus(row.status),
    mergeStatus: row.merge_status === 'review_required' ? 'review_required' : 'never_auto_merged',
    autoMerge: false,
    diagnosis: row.diagnosis,
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    incorrectAssumptions: Array.isArray(row.incorrect_assumptions)
      ? row.incorrect_assumptions
      : [],
    originalContent: row.original_content ?? '',
    proposedContent: row.proposed_content ?? '',
    patchDiff: row.patch_diff ?? '',
    decisionNote: row.decision_note ?? null,
    decidedAt: toIso(row.decided_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

function buildProposedPatch(params: {
  filePath: string;
  classification: RepairClassification;
  expectedValue: string | null;
  actualValue: string | null;
  originalInput?: string | null;
  errorType: string;
  testName: string;
}): { originalContent: string; proposedContent: string; patchDiff: string } {
  const originalContent =
    params.originalInput && params.originalInput.trim().length > 0
      ? params.originalInput
      : params.classification === 'environment'
        ? `// Environment check for ${params.testName}\n// Ensure required runtime dependencies and env vars are configured.`
        : params.classification === 'broken_test'
          ? `// Test: ${params.testName}\nexpect(result).toEqual(${params.expectedValue ?? 'expectedValue'});`
          : `// Failing behavior in ${params.filePath} (${params.errorType})\n// Expected: ${params.expectedValue ?? 'valid result'}\n// Actual:   ${params.actualValue ?? 'failure'}`;

  let proposedContent = originalContent;
  if (params.classification === 'broken_test') {
    if (
      params.expectedValue &&
      params.actualValue &&
      originalContent.includes(params.expectedValue)
    ) {
      proposedContent = originalContent.replace(params.expectedValue, params.actualValue);
    } else {
      proposedContent = `${originalContent}\n// Suggested repair: use resilient wait/locator and verify current contract.`;
    }
  } else if (params.classification === 'environment') {
    proposedContent = `${originalContent}\n// Suggested check: add readiness wait, verify service URL & env configuration before running.`;
  } else {
    proposedContent = `${originalContent}\n// Suggested fix: guard null/undefined inputs and restore expected contract for ${params.expectedValue ?? params.testName}.`;
  }

  const patchDiff = generateUnifiedReviewPatch(params.filePath, originalContent, proposedContent);
  return { originalContent, proposedContent, patchDiff };
}

@Injectable()
export class RepairService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    private readonly repairApprovalService: RepairApprovalService,
  ) {}

  private async lookupSourceContext(params: {
    organizationId: string;
    repositoryId: string;
    executionId: string;
    filePath: string | null;
    testName: string;
  }): Promise<{
    artifactLogs: string[];
    artifactExcerpt: string | null;
    graphNodes: CodeNodeContextRow[];
    graphExcerpt: string | null;
  }> {
    const artifactRes = await this.database.query<ArtifactContextRow>(
      `SELECT name, artifact_type, content_text
       FROM execution_artifacts
       WHERE execution_id = $1
         AND organization_id = $2
         AND content_text IS NOT NULL
         AND artifact_type IN ('log', 'stack_trace', 'junit', 'report', 'other')
       ORDER BY created_at ASC
       LIMIT 10`,
      [params.executionId, params.organizationId],
    );

    const artifactLogs: string[] = [];
    let artifactExcerpt: string | null = null;
    const baseFileName = params.filePath ? params.filePath.split('/').pop() ?? '' : '';
    for (const artifact of artifactRes.rows) {
      const content = artifact.content_text?.trim();
      if (!content) continue;
      if (
        !artifactExcerpt &&
        ((baseFileName && artifact.name.includes(baseFileName)) ||
          artifact.artifact_type === 'stack_trace' ||
          artifact.artifact_type === 'log')
      ) {
        artifactExcerpt = content.slice(0, 1200);
      }
      artifactLogs.push(`[artifact:${artifact.name}] ${content.slice(0, 400)}`);
    }

    const fileSearch = params.filePath && params.filePath !== 'unknown' ? params.filePath : '';
    const tokenSearch = slugifyId(params.testName).split('-').find((t) => t.length >= 3) ?? '';
    const nodeRes = await this.database.query<CodeNodeContextRow>(
      `SELECT node_type, name, qualified_name, file_path, line_start, line_end, language
       FROM code_nodes
       WHERE repository_id = $1
         AND organization_id = $2
         AND (
           ($3 <> '' AND LOWER(file_path) LIKE '%' || LOWER($3) || '%')
           OR ($4 <> '' AND LOWER(name) LIKE '%' || LOWER($4) || '%')
         )
       ORDER BY line_start ASC NULLS LAST
       LIMIT 8`,
      [params.repositoryId, params.organizationId, fileSearch, tokenSearch],
    );

    const graphNodes = Array.isArray(nodeRes.rows) ? nodeRes.rows : [];
    const graphExcerpt =
      graphNodes.length > 0
        ? graphNodes
            .map(
              (node) =>
                `${node.node_type} ${node.qualified_name} (${node.file_path}${node.line_start ? `:${node.line_start}` : ''})`,
            )
            .join('\n')
        : null;

    return { artifactLogs, artifactExcerpt, graphNodes, graphExcerpt };
  }

  async createRepairForFailedTest(
    actorUserId: string,
    rawExecutionId: string,
    rawTestId: string,
    rawBody: unknown,
  ): Promise<TestRepairResponse> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const decodedTestId = decodeURIComponent(rawTestId).trim();
    if (!decodedTestId) {
      throw new BadRequestException('Test identifier is required.');
    }

    const execRes = await this.database.query<ExecutionRepairLookupRow>(
      `SELECT id, organization_id, repository_id, branch, framework, status, error, logs, test_results, stack_traces
       FROM test_executions
       WHERE id = $1
       LIMIT 1`,
      [executionId],
    );
    const execution = execRes.rows[0];
    if (!execution) {
      throw new NotFoundException('Execution not found.');
    }

    const { role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      execution.organization_id,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot generate test repair proposals.');
    }

    const parsed = createRepairSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message ?? 'Invalid repair request payload.',
      );
    }
    const input = parsed.data;

    const results = Array.isArray(execution.test_results) ? execution.test_results : [];
    const failedResults = results.filter(
      (r) => r.status === 'failed' || r.status === 'error',
    );
    const traces = Array.isArray(execution.stack_traces) ? execution.stack_traces : [];
    const baseLogs = [
      ...(Array.isArray(execution.logs) ? execution.logs : []),
      ...(input.logs ?? []),
    ];

    // Match failed test by exact name, slug, or 0-based numeric index.
    const indexMatch = /^\d+$/.test(decodedTestId) ? Number(decodedTestId) : -1;
    let matchedTest =
      results.find((r) => r.name === decodedTestId) ??
      results.find((r) => slugifyId(r.name) === slugifyId(decodedTestId)) ??
      (indexMatch >= 0 && indexMatch < failedResults.length ? failedResults[indexMatch] : undefined) ??
      (indexMatch >= 0 && indexMatch < results.length ? results[indexMatch] : undefined);

    if (!matchedTest && input.testName) {
      matchedTest = {
        name: input.testName,
        file: input.filePath ?? null,
        status: 'failed',
        durationMs: 0,
        errorMessage: input.errorMessage ?? execution.error ?? 'Test failed',
        stackTrace: input.stackTrace ?? null,
      };
    } else if (!matchedTest && decodedTestId === '0' && failedResults.length === 0 && execution.error) {
      matchedTest = {
        name: execution.error.slice(0, 120),
        file: input.filePath ?? null,
        status: 'failed',
        durationMs: 0,
        errorMessage: execution.error,
        stackTrace: traces[0]?.raw ?? null,
      };
    } else if (!matchedTest && traces.length > 0) {
      const trace = traces.find(
        (t) =>
          t.testName === decodedTestId ||
          slugifyId(t.testName) === slugifyId(decodedTestId),
      );
      if (trace) {
        matchedTest = {
          name: trace.testName,
          file: trace.file,
          status: 'failed',
          durationMs: 0,
          errorMessage: trace.message,
          stackTrace: trace.raw,
        };
      }
    }

    if (!matchedTest) {
      throw new NotFoundException(`Failed test "${decodedTestId}" not found in execution.`);
    }

    const matchedTrace = traces.find((t) => t.testName === matchedTest.name);
    const errorMessage = input.errorMessage ?? matchedTest.errorMessage ?? execution.error ?? null;
    const stackTrace = input.stackTrace ?? matchedTest.stackTrace ?? matchedTrace?.raw ?? null;
    const fallbackFile = input.filePath ?? matchedTest.file ?? matchedTrace?.file ?? null;

    const context = await this.lookupSourceContext({
      organizationId: execution.organization_id,
      repositoryId: execution.repository_id,
      executionId: execution.id,
      filePath: fallbackFile,
      testName: matchedTest.name,
    });

    const hasProvidedContent = Boolean(
      (input.sourceContent && input.sourceContent.trim().length > 0) ||
        (input.testContent && input.testContent.trim().length > 0),
    );
    const resolvedSourceContent =
      input.sourceContent ??
      (hasProvidedContent ? undefined : (context.artifactExcerpt ?? context.graphExcerpt));
    const sourceContextOrigin: RepairDiagnosis['sourceContextOrigin'] = hasProvidedContent
      ? 'provided'
      : context.artifactExcerpt
        ? 'artifact'
        : context.graphExcerpt
          ? 'knowledge_graph'
          : 'none';

    const logs = [...baseLogs, ...context.artifactLogs];

    const analysis = analyzeTestFailure({
      testName: matchedTest.name,
      filePath: fallbackFile,
      errorMessage,
      stackTrace,
      logs,
      sourceContent: resolvedSourceContent,
      testContent: input.testContent,
    });

    const evidence: RepairEvidenceItem[] = [...analysis.evidence];
    if (context.graphNodes.length > 0) {
      evidence.push({
        type: 'source_code',
        summary: `Matched ${context.graphNodes.length} analyzed symbol(s) in repository knowledge graph`,
        detail: context.graphExcerpt ?? undefined,
      });
    }

    const classification = classifyTestFailure({ ...analysis, evidence });
    const diagnosis: RepairDiagnosis = {
      summary: `${classification.classification.replace('_', ' ')} detected in "${matchedTest.name}" (${analysis.errorType})`,
      errorType: analysis.errorType,
      rootCause:
        analysis.incorrectAssumptions[0]?.summary ??
        errorMessage ??
        'Failure cause requires manual inspection.',
      expectedValue: analysis.expectedValue,
      actualValue: analysis.actualValue,
      filePath: analysis.filePath,
      lineNumber: analysis.lineNumber,
      sourceExcerpt: analysis.sourceExcerpt,
      classification: classification.classification,
      rationale: classification.rationale,
      confidence: Math.round(classification.confidence * 1000) / 1000,
      recommendedAction: classification.recommendedAction,
      sourceContextOrigin,
    };

    const { originalContent, proposedContent, patchDiff } = buildProposedPatch({
      filePath: analysis.filePath,
      classification: classification.classification,
      expectedValue: analysis.expectedValue,
      actualValue: analysis.actualValue,
      originalInput:
        classification.classification === 'broken_test'
          ? (input.testContent ?? input.sourceContent)
          : (input.sourceContent ?? input.testContent),
      errorType: analysis.errorType,
      testName: matchedTest.name,
    });

    const insertRes = await this.database.query<TestRepairRow>(
      `INSERT INTO test_repairs (
        organization_id, repository_id, execution_id, created_by,
        test_id, test_name, file_path, line_number,
        classification, confidence, status, merge_status, auto_merge,
        diagnosis, evidence, incorrect_assumptions,
        original_content, proposed_content, patch_diff
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, $8,
        $9, $10, 'proposed', 'never_auto_merged', false,
        $11::jsonb, $12::jsonb, $13::jsonb,
        $14, $15, $16
      )
      RETURNING *`,
      [
        execution.organization_id,
        execution.repository_id,
        execution.id,
        actorUserId,
        decodedTestId,
        matchedTest.name,
        analysis.filePath,
        analysis.lineNumber,
        classification.classification,
        Math.round(classification.confidence * 1000) / 1000,
        JSON.stringify(diagnosis),
        JSON.stringify(evidence),
        JSON.stringify(analysis.incorrectAssumptions),
        originalContent,
        proposedContent,
        patchDiff,
      ],
    );

    return toResponse(insertRes.rows[0]);
  }

  async getRepair(actorUserId: string, rawRepairId: string): Promise<TestRepairResponse> {
    const repairId = assertValidOrganizationId(rawRepairId);
    const res = await this.database.query<TestRepairRow>(
      `SELECT tr.*, rar.rerun_execution_id, rar.relevant_tests
       FROM test_repairs tr
       LEFT JOIN repair_approval_requests rar ON rar.id = tr.approval_proposal_id
       WHERE tr.id = $1
       LIMIT 1`,
      [repairId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Repair proposal not found.');
    }
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, row.organization_id);
    return toResponse(row);
  }

  async listRepositoryRepairs(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<TestRepairListResponse> {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{ id: string; organization_id: string }>(
      `SELECT id, organization_id FROM repositories WHERE id = $1 LIMIT 1`,
      [repositoryId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found.');
    }
    await this.organizationsService.requireMembershipOrNotFound(actorUserId, repo.organization_id);
    const res = await this.database.query<TestRepairRow>(
      `SELECT tr.*, rar.rerun_execution_id, rar.relevant_tests
       FROM test_repairs tr
       LEFT JOIN repair_approval_requests rar ON rar.id = tr.approval_proposal_id
       WHERE tr.repository_id = $1 AND tr.organization_id = $2
       ORDER BY tr.created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      repairs: res.rows.map((row) => toResponse(row)),
    };
  }

  async approveRepair(
    actorUserId: string,
    rawRepairId: string,
    rawBody: unknown,
  ): Promise<TestRepairResponse> {
    const repairId = assertValidOrganizationId(rawRepairId);
    const parsed = approveRepairSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid approval payload.');
    }

    const existingRes = await this.database.query<TestRepairRow>(
      `SELECT tr.*, rar.rerun_execution_id, rar.relevant_tests
       FROM test_repairs tr
       LEFT JOIN repair_approval_requests rar ON rar.id = tr.approval_proposal_id
       WHERE tr.id = $1
       LIMIT 1`,
      [repairId],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundException('Repair proposal not found.');
    }
    const { role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      existing.organization_id,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot approve repair proposals.');
    }
    if (existing.status === 'rejected') {
      throw new BadRequestException(
        'Rejected repair proposals cannot be approved. Generate a new diagnosis instead.',
      );
    }
    if (existing.status === 'approved_pending_rerun' && existing.approval_proposal_id) {
      return toResponse(existing);
    }

    const execBranchRes = await this.database.query<{ branch: string }>(
      `SELECT branch FROM test_executions WHERE id = $1 LIMIT 1`,
      [existing.execution_id],
    );
    const branch = execBranchRes.rows[0]?.branch ?? 'main';
    const relevantTests =
      parsed.data.relevantTests && parsed.data.relevantTests.length > 0
        ? parsed.data.relevantTests
        : existing.file_path && existing.file_path !== 'unknown'
          ? [existing.file_path]
          : [existing.test_name];

    const approvalNote =
      parsed.data.note ?? 'Approved for review patch and targeted re-run (never auto-merged).';

    let proposalId = existing.approval_proposal_id;
    if (!proposalId) {
      const proposal = await this.repairApprovalService.createProposal(
        actorUserId,
        existing.repository_id,
        {
          title: `Repair ${existing.classification}: ${existing.test_name}`.slice(0, 255),
          filePath:
            existing.file_path && existing.file_path !== 'unknown'
              ? existing.file_path
              : existing.test_name,
          branch,
          rationale: existing.diagnosis?.rationale ?? '',
          originalContent: existing.original_content,
          proposedContent: existing.proposed_content,
          relevantTests,
          sourceExecutionId: existing.execution_id,
        },
      );
      proposalId = proposal.proposalId;
    }

    const approvedProposal = await this.repairApprovalService.approveProposal(
      actorUserId,
      proposalId,
      {
        note: approvalNote,
        relevantTests,
      },
    );

    const updateRes = await this.database.query<TestRepairRow>(
      `UPDATE test_repairs
       SET status = 'approved_pending_rerun',
           merge_status = 'review_required',
           auto_merge = false,
           approval_proposal_id = $2,
           patch_diff = $3,
           decided_by = $4,
           decision_note = $5,
           decided_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [repairId, proposalId, approvedProposal.reviewPatch, actorUserId, approvalNote],
    );

    return toResponse(updateRes.rows[0], {
      rerunExecutionId: approvedProposal.rerunExecutionId,
      relevantTests: approvedProposal.relevantTests,
    });
  }

  async rejectRepair(
    actorUserId: string,
    rawRepairId: string,
    rawBody: unknown,
  ): Promise<TestRepairResponse> {
    const repairId = assertValidOrganizationId(rawRepairId);
    const parsed = rejectRepairSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid rejection payload.');
    }

    const existingRes = await this.database.query<TestRepairRow>(
      `SELECT tr.*, rar.rerun_execution_id, rar.relevant_tests
       FROM test_repairs tr
       LEFT JOIN repair_approval_requests rar ON rar.id = tr.approval_proposal_id
       WHERE tr.id = $1
       LIMIT 1`,
      [repairId],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundException('Repair proposal not found.');
    }
    const { role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      existing.organization_id,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot reject repair proposals.');
    }

    const decisionNote = parsed.data.note ?? 'Rejected by reviewer.';
    if (existing.approval_proposal_id) {
      await this.repairApprovalService.rejectProposal(actorUserId, existing.approval_proposal_id, {
        note: decisionNote,
      });
    }

    const updateRes = await this.database.query<TestRepairRow>(
      `UPDATE test_repairs
       SET status = 'rejected',
           merge_status = 'never_auto_merged',
           auto_merge = false,
           decided_by = $2,
           decision_note = $3,
           decided_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [repairId, actorUserId, decisionNote],
    );

    return toResponse(updateRes.rows[0], {
      rerunExecutionId: existing.rerun_execution_id ?? null,
    });
  }
}
