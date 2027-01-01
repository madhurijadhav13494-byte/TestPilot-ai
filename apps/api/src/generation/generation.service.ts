import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  DetectedConventions,
  IdentifiedEndpoint,
  IdentifiedModel,
  ParsedClass,
  ParsedFunction,
} from '../analysis';
import { DatabaseService } from '../common/database';
import { MetricsService } from '../common/monitoring';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import { createTestGenerationSchema, reviewTestGenerationSchema } from './generation.schemas';
import type {
  GeneratedTestCase,
  TestCategory,
  TestGenerationConventions,
  TestGenerationResponse,
  TestValidationStatus,
} from './generation.types';
import {
  type AssertionBasisRecord,
  validateBatchAssertions,
} from './oracles';
import { generateTestsFromContext } from './prompting';
import {
  type BatchValidationPipelineResult,
  runValidationAndImprovementPipeline,
} from './validation';

interface TestGenerationRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string | null;
  created_by: string | null;
  categories: TestCategory[];
  framework: string;
  language: string;
  status: string;
  validation_status: string;
  validation_issues: string[];
  validation_pipeline?: BatchValidationPipelineResult | null;
  assertion_basis?: AssertionBasisRecord[] | null;
  conventions_used: TestGenerationConventions;
  generated_tests: GeneratedTestCase[];
  created_at: Date | string;
  updated_at: Date | string;
}

interface AnalysisContextRow {
  id: string;
  conventions: DetectedConventions | null;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toGenerationResponse(row: TestGenerationRow): TestGenerationResponse {
  const status =
    row.status === 'validated' || row.status === 'approved' || row.status === 'rejected'
      ? row.status
      : 'generated';
  const validationStatus: TestValidationStatus =
    row.validation_status === 'warning' || row.validation_status === 'invalid'
      ? row.validation_status
      : 'valid';
  return {
    id: row.id,
    generationId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    createdBy: row.created_by,
    categories: Array.isArray(row.categories) ? row.categories : [],
    framework: row.framework,
    language: row.language,
    status,
    validationStatus,
    validationIssues: Array.isArray(row.validation_issues) ? row.validation_issues : [],
    validationPipeline: row.validation_pipeline ?? null,
    assertionBasisRecords: Array.isArray(row.assertion_basis) ? row.assertion_basis : [],
    conventionsUsed: row.conventions_used,
    generatedTests: Array.isArray(row.generated_tests) ? row.generated_tests : [],
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

@Injectable()
export class GenerationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  private async getAccessibleRepo(actorUserId: string, rawRepositoryId: string) {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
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
    return { repo, role: membership.role };
  }

  async generateTests(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<TestGenerationResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot generate tests');
    }

    const parsed = createTestGenerationSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid test generation request',
        errors: details,
      });
    }

    const { analysisId, categories, framework, targetFiles, requirements } = parsed.data;
    let analysisRow: AnalysisContextRow | null = null;

    if (analysisId) {
      const aRes = await this.database.query<AnalysisContextRow>(
        `SELECT id, conventions, functions, classes, endpoints, models
         FROM repository_analyses
         WHERE id = $1 AND repository_id = $2 AND organization_id = $3
         LIMIT 1`,
        [analysisId, repo.id, repo.organization_id],
      );
      analysisRow = aRes.rows[0] ?? null;
      if (!analysisRow) {
        throw new NotFoundException('Referenced analysis not found for this repository');
      }
    } else {
      const latestRes = await this.database.query<AnalysisContextRow>(
        `SELECT id, conventions, functions, classes, endpoints, models
         FROM repository_analyses
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 1`,
        [repo.id, repo.organization_id],
      );
      analysisRow = latestRes.rows[0] ?? null;
    }

    const generated = generateTestsFromContext({
      repositoryName: repo.full_name,
      categories,
      frameworkOverride: framework,
      targetFiles,
      conventions: analysisRow?.conventions ?? null,
      functions: Array.isArray(analysisRow?.functions) ? analysisRow.functions : [],
      classes: Array.isArray(analysisRow?.classes) ? analysisRow.classes : [],
      endpoints: Array.isArray(analysisRow?.endpoints) ? analysisRow.endpoints : [],
      models: Array.isArray(analysisRow?.models) ? analysisRow.models : [],
    });

    const pipelineResult = await runValidationAndImprovementPipeline(generated.generatedTests);
    const assertionBasisRecords = validateBatchAssertions(pipelineResult.tests, {
      ...(requirements && requirements.length > 0 ? { requirements } : {}),
      functions: Array.isArray(analysisRow?.functions) ? analysisRow.functions : [],
      classes: Array.isArray(analysisRow?.classes) ? analysisRow.classes : [],
      endpoints: Array.isArray(analysisRow?.endpoints) ? analysisRow.endpoints : [],
      models: Array.isArray(analysisRow?.models) ? analysisRow.models : [],
    });

    const insertRes = await this.database.query<TestGenerationRow>(
      `INSERT INTO test_generations (
         organization_id, repository_id, analysis_id, created_by, categories,
         framework, language, status, validation_status, validation_issues,
         validation_pipeline, assertion_basis, conventions_used, generated_tests
       )
       VALUES (
         $1, $2, $3, $4, $5::jsonb,
         $6, $7, $8, $9, $10::jsonb,
         $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb
       )
       RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        analysisRow?.id ?? null,
        actorUserId,
        JSON.stringify(categories),
        generated.conventionsUsed.framework,
        generated.conventionsUsed.primaryLanguage,
        pipelineResult.report.status === 'valid' ? 'validated' : 'generated',
        pipelineResult.report.status,
        JSON.stringify(pipelineResult.report.issues),
        JSON.stringify(pipelineResult.report),
        JSON.stringify(assertionBasisRecords),
        JSON.stringify(generated.conventionsUsed),
        JSON.stringify(pipelineResult.tests),
      ],
    );

    const created = insertRes.rows[0];
    if (this.metrics) {
      const record = this.metrics.recordTelemetryEvent({
        eventType: 'ai_action',
        action: 'generation.generate_tests',
        organizationId: repo.organization_id,
        actorUserId,
        resourceId: created.id,
        status: 'completed',
        durationMs: 0,
        metadata: {
          repositoryId: repo.id,
          framework: generated.conventionsUsed.framework,
          language: generated.conventionsUsed.primaryLanguage,
          categories,
          generatedCount: pipelineResult.tests.length,
          validationStatus: pipelineResult.report.status,
        },
      });
      try {
        await this.database.query(
          `INSERT INTO telemetry_events (
             trace_id, span_id, event_type, action, service,
             organization_id, actor_user_id, resource_id, status,
             duration_ms, metadata, retention_days, retention_until
           )
           VALUES ($1, $2, 'ai_action', $3, 'api', $4, $5, $6, $7, $8, $9::jsonb, $10, $11)`,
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

    return toGenerationResponse(created);
  }

  async listGenerations(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<{ repositoryId: string; generations: TestGenerationResponse[] }> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<TestGenerationRow>(
      `SELECT *
       FROM test_generations
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 25`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      generations: res.rows.map(toGenerationResponse),
    };
  }

  async reviewGeneration(
    actorUserId: string,
    rawRepositoryId: string,
    rawGenerationId: string,
    rawInput: unknown,
  ): Promise<TestGenerationResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot review generated tests');
    }

    const generationId = assertValidOrganizationId(rawGenerationId);
    const parsed = reviewTestGenerationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid review payload',
      });
    }

    const existingRes = await this.database.query<TestGenerationRow>(
      `SELECT *
       FROM test_generations
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [generationId, repo.id, repo.organization_id],
    );
    const row = existingRes.rows[0];
    if (!row) {
      throw new NotFoundException('Test generation not found');
    }

    const { status, testId } = parsed.data;
    const tests = Array.isArray(row.generated_tests) ? [...row.generated_tests] : [];
    const nextTests = tests.map((t) =>
      !testId || t.id === testId ? { ...t, reviewStatus: status } : t,
    );

    if (testId && !tests.some((t) => t.id === testId)) {
      throw new NotFoundException('Generated test case not found');
    }

    const allApproved = nextTests.length > 0 && nextTests.every((t) => t.reviewStatus === 'approved');
    const allRejected = nextTests.length > 0 && nextTests.every((t) => t.reviewStatus === 'rejected');
    const nextBatchStatus = testId
      ? allApproved
        ? 'approved'
        : allRejected
          ? 'rejected'
          : row.status
      : status;

    const updatedRes = await this.database.query<TestGenerationRow>(
      `UPDATE test_generations
       SET status = $2,
           generated_tests = $3::jsonb
       WHERE id = $1
       RETURNING *`,
      [generationId, nextBatchStatus, JSON.stringify(nextTests)],
    );

    return toGenerationResponse(updatedRes.rows[0]);
  }
}
