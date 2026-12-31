import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { OrganizationsService } from '../../organizations';
import { impactAnalysisSchema } from '../analysis.schemas';
import type {
  IdentifiedEndpoint,
  IdentifiedModel,
  ModuleDependencyEdge,
  ParsedClass,
  ParsedFunction,
} from '../analysis.types';
import { analyzeImpact, type ImpactAnalyzerEdge, type ImpactAnalyzerGeneratedTest } from './impact-analyzer';
import type {
  ImpactAnalysisResponse,
  ImpactAnalysisSummaryStats,
  ImpactedEndpointItem,
  ImpactedFileItem,
  ImpactedModelItem,
  ImpactedSymbolItem,
  ImpactedTestItem,
  ImpactRecommendedScope,
  ImpactRiskLevel,
} from './impact-analysis.types';

interface ImpactAnalysisRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string | null;
  requested_by: string | null;
  base_ref: string | null;
  head_ref: string | null;
  pr_number: number | null;
  changed_files: string[];
  impacted_files: ImpactedFileItem[];
  impacted_symbols: ImpactedSymbolItem[];
  impacted_endpoints: ImpactedEndpointItem[];
  impacted_models: ImpactedModelItem[];
  impacted_tests: ImpactedTestItem[];
  risk_score: number;
  risk_level: string;
  recommended_scope: string;
  summary: ImpactAnalysisSummaryStats;
  created_at: Date | string;
}

interface LatestAnalysisRow {
  id: string;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
  dependencies: ModuleDependencyEdge[];
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toResponse(row: ImpactAnalysisRow): ImpactAnalysisResponse {
  return {
    id: row.id,
    impactAnalysisId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    requestedBy: row.requested_by,
    baseRef: row.base_ref,
    headRef: row.head_ref,
    prNumber: row.pr_number !== null && row.pr_number !== undefined ? Number(row.pr_number) : null,
    changedFiles: Array.isArray(row.changed_files) ? row.changed_files : [],
    impactedFiles: Array.isArray(row.impacted_files) ? row.impacted_files : [],
    impactedSymbols: Array.isArray(row.impacted_symbols) ? row.impacted_symbols : [],
    impactedEndpoints: Array.isArray(row.impacted_endpoints) ? row.impacted_endpoints : [],
    impactedModels: Array.isArray(row.impacted_models) ? row.impacted_models : [],
    impactedTests: Array.isArray(row.impacted_tests) ? row.impacted_tests : [],
    riskScore: Number(row.risk_score ?? 0),
    riskLevel: row.risk_level as ImpactRiskLevel,
    recommendedScope: row.recommended_scope as ImpactRecommendedScope,
    summary: row.summary ?? {
      changedFilesCount: 0,
      impactedFilesCount: 0,
      directChangesCount: 0,
      transitiveDependentsCount: 0,
      impactedSymbolsCount: 0,
      impactedEndpointsCount: 0,
      impactedModelsCount: 0,
      impactedTestsCount: 0,
    },
    createdAt: toIso(row.created_at),
  };
}

@Injectable()
export class ImpactAnalysisService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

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

  private async deriveChangedFiles(params: {
    repositoryId: string;
    organizationId: string;
    headRef?: string;
    prNumber?: number;
  }): Promise<string[]> {
    const fileSet = new Set<string>();

    if (params.prNumber !== undefined) {
      const prEvents = await this.database.query<{ changed_files: unknown }>(
        `SELECT changed_files
         FROM repository_events
         WHERE repository_id = $1 AND organization_id = $2 AND pr_number = $3
         ORDER BY received_at DESC
         LIMIT 20`,
        [params.repositoryId, params.organizationId, params.prNumber],
      );
      for (const row of prEvents.rows) {
        if (Array.isArray(row.changed_files)) {
          for (const item of row.changed_files) {
            if (typeof item === 'string' && item.trim()) fileSet.add(item.trim());
          }
        }
      }
    }

    if (fileSet.size === 0 && params.headRef) {
      const commitsRes = await this.database.query<{ changed_files: unknown }>(
        `SELECT changed_files
         FROM repository_commits
         WHERE repository_id = $1 AND organization_id = $2
           AND (branch = $3 OR sha = $3)
         ORDER BY committed_at DESC NULLS LAST, created_at DESC
         LIMIT 25`,
        [params.repositoryId, params.organizationId, params.headRef],
      );
      for (const row of commitsRes.rows) {
        if (Array.isArray(row.changed_files)) {
          for (const item of row.changed_files) {
            if (typeof item === 'string' && item.trim()) fileSet.add(item.trim());
          }
        }
      }
    }

    if (fileSet.size === 0) {
      const eventsRes = await this.database.query<{ changed_files: unknown }>(
        `SELECT changed_files
         FROM repository_events
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY received_at DESC
         LIMIT 25`,
        [params.repositoryId, params.organizationId],
      );
      for (const row of eventsRes.rows) {
        if (Array.isArray(row.changed_files)) {
          for (const item of row.changed_files) {
            if (typeof item === 'string' && item.trim()) fileSet.add(item.trim());
          }
        }
      }
    }

    return Array.from(fileSet);
  }

  async runImpactAnalysis(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<ImpactAnalysisResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot run impact analysis');
    }

    const parsed = impactAnalysisSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid impact analysis request payload',
        errors: details,
      });
    }

    const changedFiles =
      parsed.data.changedFiles && parsed.data.changedFiles.length > 0
        ? parsed.data.changedFiles
        : await this.deriveChangedFiles({
            repositoryId: repo.id,
            organizationId: repo.organization_id,
            headRef: parsed.data.headRef,
            prNumber: parsed.data.prNumber,
          });

    const latestRes = await this.database.query<LatestAnalysisRow>(
      `SELECT id, functions, classes, endpoints, models, dependencies
       FROM repository_analyses
       WHERE repository_id = $1 AND organization_id = $2
         ${parsed.data.analysisId ? 'AND id = $3' : ''}
       ORDER BY created_at DESC
       LIMIT 1`,
      parsed.data.analysisId
        ? [repo.id, repo.organization_id, parsed.data.analysisId]
        : [repo.id, repo.organization_id],
    );
    const latest = latestRes.rows[0] ?? null;

    let graphEdges: ImpactAnalyzerEdge[] = [];
    if (latest) {
      const edgeRes = await this.database.query<{
        source_file_path: string;
        target_file_path: string;
        edge_type: string;
      }>(
        `SELECT src.file_path AS source_file_path,
                tgt.file_path AS target_file_path,
                e.edge_type
         FROM code_edges e
         INNER JOIN code_nodes src ON src.id = e.source_node_id
         INNER JOIN code_nodes tgt ON tgt.id = e.target_node_id
         WHERE e.repository_id = $1 AND e.organization_id = $2 AND e.analysis_id = $3
         LIMIT 500`,
        [repo.id, repo.organization_id, latest.id],
      );
      graphEdges = edgeRes.rows.map((r) => ({
        sourceFilePath: r.source_file_path,
        targetFilePath: r.target_file_path,
        edgeType: r.edge_type,
      }));
    }

    const genRes = await this.database.query<{ generated_tests: unknown }>(
      `SELECT generated_tests
       FROM test_generations
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 5`,
      [repo.id, repo.organization_id],
    );
    const generatedTests: ImpactAnalyzerGeneratedTest[] = [];
    for (const row of genRes.rows) {
      if (Array.isArray(row.generated_tests)) {
        for (const item of row.generated_tests) {
          if (item && typeof item === 'object' && 'title' in item && 'category' in item) {
            const rec = item as { title?: unknown; category?: unknown; targetFile?: unknown };
            if (typeof rec.title === 'string' && typeof rec.category === 'string') {
              generatedTests.push({
                title: rec.title,
                category: rec.category,
                targetFile: typeof rec.targetFile === 'string' ? rec.targetFile : null,
              });
            }
          }
        }
      }
    }

    const result = analyzeImpact({
      changedFiles,
      functions: Array.isArray(latest?.functions) ? latest.functions : [],
      classes: Array.isArray(latest?.classes) ? latest.classes : [],
      endpoints: Array.isArray(latest?.endpoints) ? latest.endpoints : [],
      models: Array.isArray(latest?.models) ? latest.models : [],
      dependencies: Array.isArray(latest?.dependencies) ? latest.dependencies : [],
      graphEdges,
      generatedTests,
    });

    const insertRes = await this.database.query<ImpactAnalysisRow>(
      `INSERT INTO impact_analyses (
         organization_id, repository_id, analysis_id, requested_by,
         base_ref, head_ref, pr_number,
         changed_files, impacted_files, impacted_symbols,
         impacted_endpoints, impacted_models, impacted_tests,
         risk_score, risk_level, recommended_scope, summary
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7,
         $8::jsonb, $9::jsonb, $10::jsonb,
         $11::jsonb, $12::jsonb, $13::jsonb,
         $14, $15, $16, $17::jsonb
       )
       RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        latest?.id ?? null,
        actorUserId,
        parsed.data.baseRef ?? null,
        parsed.data.headRef ?? null,
        parsed.data.prNumber ?? null,
        JSON.stringify(result.changedFiles),
        JSON.stringify(result.impactedFiles),
        JSON.stringify(result.impactedSymbols),
        JSON.stringify(result.impactedEndpoints),
        JSON.stringify(result.impactedModels),
        JSON.stringify(result.impactedTests),
        result.riskScore,
        result.riskLevel,
        result.recommendedScope,
        JSON.stringify(result.summary),
      ],
    );

    return toResponse(insertRes.rows[0]);
  }

  async listImpactAnalyses(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<{ repositoryId: string; impactAnalyses: ImpactAnalysisResponse[] }> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<ImpactAnalysisRow>(
      `SELECT *
       FROM impact_analyses
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 25`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      impactAnalyses: res.rows.map(toResponse),
    };
  }
}
