import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { WorkerOrchestratorService } from '../execution/orchestrator';
import { OrganizationsService } from '../organizations';
import { runAnalysisSchema } from './analysis.schemas';
import type {
  AnalysisFileInput,
  AnalysisSummaryStats,
  CallGraphEdge,
  ComplexityReport,
  DetectedConventions,
  DetectedFramework,
  DetectedLanguage,
  FileStructureSummary,
  IdentifiedEndpoint,
  IdentifiedModel,
  ModuleDependencyEdge,
  ParsedClass,
  ParsedFunction,
  ParsedImport,
  RepositoryAnalysisResponse,
} from './analysis.types';
import { analyzeComplexity } from './complexity';
import { detectLanguagesAndFrameworks } from './detect';
import { KnowledgeGraphService } from './graph';
import { parseRepositoryFiles } from './parsers';
import { identifyEndpointsAndModels } from './symbols';

interface AnalysisRow {
  id: string;
  organization_id: string;
  repository_id: string;
  requested_by: string | null;
  worker_job_id: string | null;
  branch: string;
  commit_sha: string | null;
  status: string;
  languages: DetectedLanguage[];
  frameworks: DetectedFramework[];
  file_structure?: FileStructureSummary | null;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  imports: ParsedImport[];
  dependencies: ModuleDependencyEdge[];
  call_graph?: CallGraphEdge[] | null;
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
  complexity: ComplexityReport;
  conventions: DetectedConventions;
  summary: AnalysisSummaryStats;
  error: string | null;
  started_at: Date | string;
  completed_at: Date | string | null;
  created_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toAnalysisResponse(row: AnalysisRow): RepositoryAnalysisResponse {
  const status =
    row.status === 'queued' || row.status === 'running' || row.status === 'failed'
      ? row.status
      : 'completed';
  return {
    id: row.id,
    analysisId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    requestedBy: row.requested_by,
    workerJobId: row.worker_job_id,
    branch: row.branch,
    commitSha: row.commit_sha,
    status,
    languages: Array.isArray(row.languages) ? row.languages : [],
    frameworks: Array.isArray(row.frameworks) ? row.frameworks : [],
    fileStructure: row.file_structure ?? {
      totalFiles: 0,
      totalDirectories: 0,
      maxDepth: 0,
      rootDirectories: [],
      directories: [],
      testFiles: [],
      sourceFiles: [],
    },
    functions: Array.isArray(row.functions) ? row.functions : [],
    classes: Array.isArray(row.classes) ? row.classes : [],
    imports: Array.isArray(row.imports) ? row.imports : [],
    dependencies: Array.isArray(row.dependencies) ? row.dependencies : [],
    callGraph: Array.isArray(row.call_graph) ? row.call_graph : [],
    endpoints: Array.isArray(row.endpoints) ? row.endpoints : [],
    models: Array.isArray(row.models) ? row.models : [],
    complexity: row.complexity ?? {
      totalFiles: 0,
      totalLines: 0,
      totalCodeLines: 0,
      averageCyclomaticComplexity: 0,
      maxCyclomaticComplexity: 0,
      averageMaintainabilityIndex: 100,
      highRiskFiles: [],
      files: [],
    },
    conventions: row.conventions ?? {
      primaryLanguage: 'TypeScript',
      primaryTestFramework: 'vitest',
      quoteStyle: 'single',
      importStyle: 'esm',
      testFileSuffix: '.spec.ts',
      usesTypeScript: true,
      assertionLibrary: 'expect',
    },
    summary: row.summary ?? {
      filesAnalyzed: 0,
      functionsCount: 0,
      classesCount: 0,
      importsCount: 0,
      dependenciesCount: 0,
      endpointsCount: 0,
      modelsCount: 0,
      nodesCount: 0,
      edgesCount: 0,
    },
    error: row.error,
    startedAt: toIso(row.started_at) ?? new Date().toISOString(),
    completedAt: toIso(row.completed_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

export function runStaticAnalysis(files: AnalysisFileInput[]) {
  const { languages, frameworks, conventions, fileStructure } = detectLanguagesAndFrameworks(files);
  const { functions, classes, imports, dependencies, callGraph } = parseRepositoryFiles(files);
  const { endpoints, models } = identifyEndpointsAndModels(files);
  const complexity = analyzeComplexity(files, functions);

  return {
    languages,
    frameworks,
    fileStructure,
    conventions,
    functions,
    classes,
    imports,
    dependencies,
    callGraph,
    endpoints,
    models,
    complexity,
  };
}

@Injectable()
export class AnalysisService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    private readonly workerOrchestrator: WorkerOrchestratorService,
    private readonly knowledgeGraphService: KnowledgeGraphService,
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

  private async deriveFilesFromEvents(
    repositoryId: string,
    organizationId: string,
  ): Promise<AnalysisFileInput[]> {
    const eventsRes = await this.database.query<{ changed_files: unknown }>(
      `SELECT changed_files
       FROM repository_events
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY received_at DESC
       LIMIT 50`,
      [repositoryId, organizationId],
    );

    const fileSet = new Set<string>();
    for (const row of eventsRes.rows) {
      if (Array.isArray(row.changed_files)) {
        for (const item of row.changed_files) {
          if (typeof item === 'string' && item.trim()) {
            fileSet.add(item.trim());
          }
        }
      }
    }

    return Array.from(fileSet).map((path) => ({
      path,
      content: `// Indexed from repository events: ${path}\n`,
    }));
  }

  async runAnalysis(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<RepositoryAnalysisResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot trigger code analysis');
    }

    const parsed = runAnalysisSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid analysis request payload',
        errors: details,
      });
    }

    const branch = parsed.data.branch || repo.default_branch;
    const files: AnalysisFileInput[] =
      parsed.data.files && parsed.data.files.length > 0
        ? parsed.data.files
        : await this.deriveFilesFromEvents(repo.id, repo.organization_id);

    const workerJob = await this.workerOrchestrator.enqueueJob(actorUserId, repo.organization_id, {
      kind: 'code-analysis',
      payload: {
        repositoryId: repo.id,
        fullName: repo.full_name,
        branch,
        commitSha: parsed.data.commitSha ?? null,
        filesCount: files.length,
      },
    });

    const result = runStaticAnalysis(files);

    return this.database.withTransaction(async (client) => {
      const initialSummary: AnalysisSummaryStats = {
        filesAnalyzed: files.length,
        functionsCount: result.functions.length,
        classesCount: result.classes.length,
        importsCount: result.imports.length,
        dependenciesCount: result.dependencies.length,
        endpointsCount: result.endpoints.length,
        modelsCount: result.models.length,
        callEdgesCount: result.callGraph.length,
        testFilesCount: result.fileStructure.testFiles.length,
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
           $1, $2, $3, $4, $5, $6,
           'completed', $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb,
           $14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb, NOW(), NOW()
         )
         RETURNING *`,
        [
          repo.organization_id,
          repo.id,
          actorUserId,
          workerJob.jobId,
          branch,
          parsed.data.commitSha ?? null,
          JSON.stringify(result.languages),
          JSON.stringify(result.frameworks),
          JSON.stringify(result.fileStructure),
          JSON.stringify(result.functions),
          JSON.stringify(result.classes),
          JSON.stringify(result.imports),
          JSON.stringify(result.dependencies),
          JSON.stringify(result.callGraph),
          JSON.stringify(result.endpoints),
          JSON.stringify(result.models),
          JSON.stringify(result.complexity),
          JSON.stringify(result.conventions),
          JSON.stringify(initialSummary),
        ],
      );

      const analysisRow = insertRes.rows[0];
      const graphCounts = await this.knowledgeGraphService.persistGraph(client, {
        organizationId: repo.organization_id,
        repositoryId: repo.id,
        analysisId: analysisRow.id,
        filePaths: files.map((f) => f.path),
        functions: result.functions,
        classes: result.classes,
        endpoints: result.endpoints,
        models: result.models,
        dependencies: result.dependencies,
        callGraph: result.callGraph,
      });

      const finalSummary: AnalysisSummaryStats = {
        ...initialSummary,
        nodesCount: graphCounts.nodesCount,
        edgesCount: graphCounts.edgesCount,
      };

      const updatedRes = await client.query<AnalysisRow>(
        `UPDATE repository_analyses
         SET summary = $2::jsonb
         WHERE id = $1
         RETURNING *`,
        [analysisRow.id, JSON.stringify(finalSummary)],
      );

      return toAnalysisResponse(updatedRes.rows[0]);
    });
  }

  async listAnalyses(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<{ repositoryId: string; analyses: RepositoryAnalysisResponse[] }> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<AnalysisRow>(
      `SELECT *
       FROM repository_analyses
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 25`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      analyses: res.rows.map(toAnalysisResponse),
    };
  }

  async getAnalysis(
    actorUserId: string,
    rawRepositoryId: string,
    rawAnalysisId: string,
  ): Promise<RepositoryAnalysisResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const analysisId = assertValidOrganizationId(rawAnalysisId);
    const res = await this.database.query<AnalysisRow>(
      `SELECT *
       FROM repository_analyses
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [analysisId, repo.id, repo.organization_id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Analysis not found');
    }
    return toAnalysisResponse(row);
  }
}
