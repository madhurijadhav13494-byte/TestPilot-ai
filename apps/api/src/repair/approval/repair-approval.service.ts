import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { ExecutionService } from '../../execution';
import { OrganizationsService } from '../../organizations';
import { createRepairProposalSchema, decideRepairProposalSchema } from './approval.schemas';
import {
  REPAIR_APPROVAL_STATUSES,
  type RepairApprovalListResponse,
  type RepairApprovalResponse,
  type RepairApprovalStatus,
} from './approval.types';
import { generateUnifiedReviewPatch } from './patch-generator';

interface RepairApprovalRow {
  id: string;
  organization_id: string;
  repository_id: string;
  source_execution_id: string | null;
  rerun_execution_id: string | null;
  created_by: string | null;
  decided_by: string | null;
  title: string;
  file_path: string;
  branch: string;
  rationale: string;
  original_content: string;
  proposed_content: string;
  review_patch: string;
  relevant_tests: string[] | null;
  status: string;
  merge_status: string;
  auto_merge: boolean;
  decision_note: string | null;
  decided_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toStatus(raw: string): RepairApprovalStatus {
  if ((REPAIR_APPROVAL_STATUSES as readonly string[]).includes(raw)) {
    return raw as RepairApprovalStatus;
  }
  return 'pending_review';
}

function toResponse(row: RepairApprovalRow): RepairApprovalResponse {
  return {
    id: row.id,
    proposalId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    sourceExecutionId: row.source_execution_id,
    rerunExecutionId: row.rerun_execution_id,
    createdBy: row.created_by,
    decidedBy: row.decided_by,
    title: row.title,
    filePath: row.file_path,
    branch: row.branch,
    rationale: row.rationale ?? '',
    originalContent: row.original_content,
    proposedContent: row.proposed_content,
    reviewPatch: row.review_patch,
    relevantTests: Array.isArray(row.relevant_tests) ? row.relevant_tests : [],
    status: toStatus(row.status),
    mergeStatus: row.merge_status === 'review_required' ? 'review_required' : 'never_auto_merged',
    autoMerge: false,
    decisionNote: row.decision_note ?? null,
    decidedAt: toIso(row.decided_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class RepairApprovalService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    private readonly executionService: ExecutionService,
  ) {}

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      default_branch: string;
    }>(`SELECT id, organization_id, default_branch FROM repositories WHERE id = $1 LIMIT 1`, [
      repositoryId,
    ]);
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

  private async getAccessibleProposal(actorUserId: string, rawProposalId: string) {
    const proposalId = assertValidOrganizationId(rawProposalId);
    const res = await this.database.query<RepairApprovalRow>(
      `SELECT * FROM repair_approval_requests WHERE id = $1 LIMIT 1`,
      [proposalId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Repair proposal not found');
    }
    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      row.organization_id,
    );
    return { row, role: membership.role };
  }

  async createProposal(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown,
  ): Promise<RepairApprovalResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot create repair proposals');
    }

    const parsed = createRepairProposalSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid repair proposal payload',
        errors: details,
      });
    }

    const input = parsed.data;
    const reviewPatch = generateUnifiedReviewPatch(
      input.filePath,
      input.originalContent,
      input.proposedContent,
    );

    const insertRes = await this.database.query<RepairApprovalRow>(
      `INSERT INTO repair_approval_requests (
         organization_id, repository_id, source_execution_id, created_by,
         title, file_path, branch, rationale,
         original_content, proposed_content, review_patch, relevant_tests,
         status, merge_status, auto_merge
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10, $11, $12::jsonb,
         'pending_review', 'never_auto_merged', false
       )
       RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        input.sourceExecutionId ?? null,
        actorUserId,
        input.title,
        input.filePath,
        input.branch || repo.default_branch,
        input.rationale,
        input.originalContent,
        input.proposedContent,
        reviewPatch,
        JSON.stringify(input.relevantTests),
      ],
    );

    return toResponse(insertRes.rows[0]);
  }

  async listProposals(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<RepairApprovalListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<RepairApprovalRow>(
      `SELECT *
       FROM repair_approval_requests
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      proposals: res.rows.map(toResponse),
    };
  }

  async getProposal(
    actorUserId: string,
    rawProposalId: string,
  ): Promise<RepairApprovalResponse> {
    const { row } = await this.getAccessibleProposal(actorUserId, rawProposalId);
    return toResponse(row);
  }

  async approveProposal(
    actorUserId: string,
    rawProposalId: string,
    rawInput: unknown = {},
  ): Promise<RepairApprovalResponse> {
    const { row, role } = await this.getAccessibleProposal(actorUserId, rawProposalId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot approve repair proposals');
    }

    const parsed = decideRepairProposalSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid repair approval payload',
        errors: details,
      });
    }

    const relevantTests =
      parsed.data.relevantTests && parsed.data.relevantTests.length > 0
        ? parsed.data.relevantTests
        : Array.isArray(row.relevant_tests) && row.relevant_tests.length > 0
          ? row.relevant_tests
          : [row.file_path];

    const reviewPatch =
      row.review_patch ||
      generateUnifiedReviewPatch(row.file_path, row.original_content, row.proposed_content);

    // Queue targeted re-run in isolated worker — NEVER auto-merge!
    const rerunExecution = await this.executionService.createExecution(
      actorUserId,
      row.repository_id,
      {
        branch: row.branch,
        testTargets: relevantTests,
        language: parsed.data.language,
        framework: parsed.data.framework,
      },
    );

    const updatedRes = await this.database.query<RepairApprovalRow>(
      `UPDATE repair_approval_requests
       SET status = 'approved_pending_rerun',
           merge_status = 'never_auto_merged',
           auto_merge = false,
           review_patch = $2,
           relevant_tests = $3::jsonb,
           rerun_execution_id = $4,
           decided_by = $5,
           decision_note = $6,
           decided_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        row.id,
        reviewPatch,
        JSON.stringify(relevantTests),
        rerunExecution.executionId,
        actorUserId,
        parsed.data.note ?? 'Approved for review patch and targeted re-run (never auto-merged).',
      ],
    );

    return toResponse(updatedRes.rows[0]);
  }

  async rejectProposal(
    actorUserId: string,
    rawProposalId: string,
    rawInput: unknown = {},
  ): Promise<RepairApprovalResponse> {
    const { row, role } = await this.getAccessibleProposal(actorUserId, rawProposalId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot reject repair proposals');
    }

    const parsed = decideRepairProposalSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid repair rejection payload',
        errors: details,
      });
    }

    const updatedRes = await this.database.query<RepairApprovalRow>(
      `UPDATE repair_approval_requests
       SET status = 'rejected',
           merge_status = 'never_auto_merged',
           auto_merge = false,
           decided_by = $2,
           decision_note = $3,
           decided_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [row.id, actorUserId, parsed.data.note ?? 'Rejected by reviewer.'],
    );

    return toResponse(updatedRes.rows[0]);
  }
}
