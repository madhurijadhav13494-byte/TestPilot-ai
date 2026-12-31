import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { OrganizationsService } from '../../organizations';
import type { GeneratedTestCase, TestValidationStatus } from '../generation.types';
import type { AssertionBasisRecord } from '../oracles';
import { approveOrRejectTestsSchema, saveApprovedTestsSchema } from './review.schemas';
import type {
  ReviewQueueSummary,
  SaveApprovedTestsResponse,
  SavedRepositoryTest,
} from './review.types';

interface GenerationRow {
  id: string;
  organization_id: string;
  repository_id: string;
  status: string;
  validation_status: string;
  assertion_basis?: Array<Record<string, unknown>> | null;
  generated_tests: GeneratedTestCase[];
}

interface SavedTestRow {
  id: string;
  organization_id: string;
  repository_id: string;
  generation_id: string;
  test_case_id: string;
  category: string;
  title: string;
  file_path: string;
  framework: string;
  language: string;
  target_symbol: string;
  assertion_basis: Record<string, unknown> | null;
  code: string;
  review_status: string;
  approved_by: string | null;
  saved_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toSavedTest(row: SavedTestRow): SavedRepositoryTest {
  return {
    id: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    generationId: row.generation_id,
    testCaseId: row.test_case_id,
    category: row.category,
    title: row.title,
    filePath: row.file_path,
    framework: row.framework,
    language: row.language,
    targetSymbol: row.target_symbol,
    assertionBasis: row.assertion_basis ?? {},
    code: row.code,
    reviewStatus: 'approved',
    approvedBy: row.approved_by,
    savedBy: row.saved_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

@Injectable()
export class GenerationReviewService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  private async getAccessibleGeneration(
    actorUserId: string,
    rawRepositoryId: string,
    rawGenerationId: string,
  ) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const generationId = assertValidOrganizationId(rawGenerationId);

    const repoRes = await this.database.query<{
      id: string;
      organization_id: string;
      full_name: string;
    }>(`SELECT id, organization_id, full_name FROM repositories WHERE id = $1 LIMIT 1`, [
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

    const genRes = await this.database.query<GenerationRow>(
      `SELECT id, organization_id, repository_id, status, validation_status, assertion_basis, generated_tests
       FROM test_generations
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [generationId, repo.id, repo.organization_id],
    );
    const generation = genRes.rows[0];
    if (!generation) {
      throw new NotFoundException('Test generation not found');
    }

    return { repo, role: membership.role, generation };
  }

  private buildSummary(
    generation: GenerationRow,
    tests: GeneratedTestCase[],
    savedTestIds: string[],
  ): ReviewQueueSummary {
    const status =
      generation.status === 'validated' ||
      generation.status === 'approved' ||
      generation.status === 'rejected'
        ? generation.status
        : 'generated';
    const validationStatus: TestValidationStatus =
      generation.validation_status === 'warning' || generation.validation_status === 'invalid'
        ? generation.validation_status
        : 'valid';

    return {
      generationId: generation.id,
      repositoryId: generation.repository_id,
      organizationId: generation.organization_id,
      status,
      validationStatus,
      counts: {
        total: tests.length,
        pending: tests.filter((t) => t.reviewStatus === 'pending').length,
        approved: tests.filter((t) => t.reviewStatus === 'approved').length,
        rejected: tests.filter((t) => t.reviewStatus === 'rejected').length,
        saved: savedTestIds.length,
      },
      tests,
      assertionBasisRecords: Array.isArray(generation.assertion_basis)
        ? (generation.assertion_basis as unknown as AssertionBasisRecord[])
        : [],
      savedTestIds,
    };
  }

  async getReviewQueue(
    actorUserId: string,
    rawRepositoryId: string,
    rawGenerationId: string,
  ): Promise<ReviewQueueSummary> {
    const { generation } = await this.getAccessibleGeneration(
      actorUserId,
      rawRepositoryId,
      rawGenerationId,
    );
    const tests = Array.isArray(generation.generated_tests) ? generation.generated_tests : [];
    const savedRes = await this.database.query<{ test_case_id: string }>(
      `SELECT test_case_id FROM repository_saved_tests
       WHERE generation_id = $1 AND repository_id = $2 AND organization_id = $3`,
      [generation.id, generation.repository_id, generation.organization_id],
    );
    return this.buildSummary(
      generation,
      tests,
      savedRes.rows.map((r) => r.test_case_id),
    );
  }

  async setDecision(
    actorUserId: string,
    rawRepositoryId: string,
    rawGenerationId: string,
    decision: 'approved' | 'rejected',
    rawInput: unknown = {},
  ): Promise<ReviewQueueSummary> {
    const { role, generation } = await this.getAccessibleGeneration(
      actorUserId,
      rawRepositoryId,
      rawGenerationId,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot approve or reject generated tests');
    }

    const parsed = approveOrRejectTestsSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid review decision payload',
      });
    }

    const targetIds = new Set<string>();
    if (parsed.data.testId) targetIds.add(parsed.data.testId);
    for (const id of parsed.data.testIds ?? []) {
      targetIds.add(id);
    }

    const tests = Array.isArray(generation.generated_tests) ? [...generation.generated_tests] : [];
    if (targetIds.size > 0) {
      for (const id of targetIds) {
        if (!tests.some((t) => t.id === id)) {
          throw new NotFoundException(`Generated test case not found: ${id}`);
        }
      }
    }

    const note = parsed.data.comment ?? parsed.data.reason ?? null;
    const reviewedAt = new Date().toISOString();

    const nextTests: GeneratedTestCase[] = tests.map((t) => {
      if (targetIds.size === 0 || targetIds.has(t.id)) {
        return {
          ...t,
          reviewStatus: decision,
          reviewComment: note,
          reviewedBy: actorUserId,
          reviewedAt,
          ...(decision === 'rejected' && note
            ? {
                validationIssues: Array.from(
                  new Set([...(t.validationIssues ?? []), `Rejected: ${note}`]),
                ),
              }
            : {}),
        };
      }
      return t;
    });

    const allApproved = nextTests.length > 0 && nextTests.every((t) => t.reviewStatus === 'approved');
    const allRejected = nextTests.length > 0 && nextTests.every((t) => t.reviewStatus === 'rejected');
    const nextBatchStatus = allApproved ? 'approved' : allRejected ? 'rejected' : generation.status;

    const updatedRes = await this.database.query<GenerationRow>(
      `UPDATE test_generations
       SET status = $2,
           generated_tests = $3::jsonb
       WHERE id = $1
       RETURNING id, organization_id, repository_id, status, validation_status, assertion_basis, generated_tests`,
      [generation.id, nextBatchStatus, JSON.stringify(nextTests)],
    );

    const savedRes = await this.database.query<{ test_case_id: string }>(
      `SELECT test_case_id FROM repository_saved_tests
       WHERE generation_id = $1 AND repository_id = $2 AND organization_id = $3`,
      [generation.id, generation.repository_id, generation.organization_id],
    );

    return this.buildSummary(
      updatedRes.rows[0],
      nextTests,
      savedRes.rows.map((r) => r.test_case_id),
    );
  }

  async saveApprovedTests(
    actorUserId: string,
    rawRepositoryId: string,
    rawGenerationId: string,
    rawInput: unknown = {},
  ): Promise<SaveApprovedTestsResponse> {
    const { repo, role, generation } = await this.getAccessibleGeneration(
      actorUserId,
      rawRepositoryId,
      rawGenerationId,
    );
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot save tests to the repository');
    }

    const parsed = saveApprovedTestsSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid save-approved payload',
      });
    }

    const tests = Array.isArray(generation.generated_tests) ? generation.generated_tests : [];
    const requestedIds = parsed.data.testIds ? new Set(parsed.data.testIds) : null;

    if (requestedIds && requestedIds.size > 0) {
      const unapprovedRequested = tests.filter(
        (t) => requestedIds.has(t.id) && t.reviewStatus !== 'approved',
      );
      if (unapprovedRequested.length > 0) {
        throw new BadRequestException({
          message: 'Only approved tests can be saved to the repository.',
          unapprovedTestIds: unapprovedRequested.map((t) => t.id),
        });
      }
      for (const id of requestedIds) {
        if (!tests.some((t) => t.id === id)) {
          throw new NotFoundException(`Generated test case not found: ${id}`);
        }
      }
    }

    const candidates = requestedIds
      ? tests.filter((t) => requestedIds.has(t.id) && t.reviewStatus === 'approved')
      : tests.filter((t) => t.reviewStatus === 'approved');

    if (candidates.length === 0) {
      throw new BadRequestException(
        'No approved tests available to save. Approve at least one test before saving to the repository.',
      );
    }

    const oracleMap = new Map<string, Record<string, unknown>>();
    if (Array.isArray(generation.assertion_basis)) {
      for (const record of generation.assertion_basis) {
        if (typeof record.testId === 'string') {
          oracleMap.set(record.testId, record);
        }
      }
    }

    const savedTests: SavedRepositoryTest[] = [];
    for (const tc of candidates) {
      // Final defense-in-depth invariant: strictly skip anything not approved
      if (tc.reviewStatus !== 'approved') continue;

      const assertionBasisPayload = oracleMap.get(tc.id) ?? {
        assertionBasis: tc.assertionBasis,
        oracleSources: ['analysis_context'],
      };

      const res = await this.database.query<SavedTestRow>(
        `INSERT INTO repository_saved_tests (
           organization_id, repository_id, generation_id, test_case_id,
           category, title, file_path, framework, language, target_symbol,
           assertion_basis, code, review_status, approved_by, saved_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, 'approved', $13, $13)
         ON CONFLICT (generation_id, test_case_id) DO UPDATE
         SET title = EXCLUDED.title,
             file_path = EXCLUDED.file_path,
             assertion_basis = EXCLUDED.assertion_basis,
             code = EXCLUDED.code,
             saved_by = EXCLUDED.saved_by
         RETURNING *`,
        [
          repo.organization_id,
          repo.id,
          generation.id,
          tc.id,
          tc.category,
          tc.title,
          tc.filePath,
          tc.framework,
          tc.language,
          tc.targetSymbol,
          JSON.stringify(assertionBasisPayload),
          tc.code,
          actorUserId,
        ],
      );
      if (res.rows[0]) {
        savedTests.push(toSavedTest(res.rows[0]));
      }
    }

    const skippedUnapprovedCount = tests.filter((t) => t.reviewStatus !== 'approved').length;

    return {
      generationId: generation.id,
      repositoryId: repo.id,
      savedCount: savedTests.length,
      skippedUnapprovedCount,
      savedTests,
    };
  }

  async listSavedTests(
    actorUserId: string,
    rawRepositoryId: string,
    rawGenerationId: string,
  ): Promise<{ generationId: string; repositoryId: string; savedTests: SavedRepositoryTest[] }> {
    const { repo, generation } = await this.getAccessibleGeneration(
      actorUserId,
      rawRepositoryId,
      rawGenerationId,
    );
    const res = await this.database.query<SavedTestRow>(
      `SELECT *
       FROM repository_saved_tests
       WHERE generation_id = $1 AND repository_id = $2 AND organization_id = $3
       ORDER BY created_at ASC`,
      [generation.id, repo.id, repo.organization_id],
    );
    return {
      generationId: generation.id,
      repositoryId: repo.id,
      savedTests: res.rows.map(toSavedTest),
    };
  }
}
