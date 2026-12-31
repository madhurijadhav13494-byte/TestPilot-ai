import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  IdentifiedEndpoint,
  ModuleDependencyEdge,
  ParsedClass,
  ParsedFunction,
} from '../analysis';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import { compareCommitToBase, type ChangedFunctionInfo, type DiffFileChange } from './diff';
import {
  mapChangedCodeToTests,
  type CandidateTestRecord,
  type GraphEdgeRecord,
  type GraphNodeRecord,
} from './mapping';
import { prioritizeImpactedTests } from './prioritize';
import { createRegressionSelectionSchema } from './regression.schemas';
import type {
  RegressionDependencyMap,
  RegressionSelectionMode,
  RegressionSelectionResponse,
  RegressionSelectionSummary,
  SelectedRegressionTest,
} from './regression.types';

interface RegressionSelectionRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string | null;
  requested_by: string | null;
  mode: string;
  base_ref: string;
  head_ref: string;
  changed_files: DiffFileChange[];
  changed_functions: ChangedFunctionInfo[];
  dependency_map: RegressionDependencyMap;
  selected_tests: SelectedRegressionTest[];
  full_suite_tests: SelectedRegressionTest[];
  rationale: string;
  summary: RegressionSelectionSummary;
  created_at: Date | string;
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

interface AnalysisRow {
  id: string;
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  dependencies: ModuleDependencyEdge[];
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
  test_case_id: string;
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

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toResponse(row: RegressionSelectionRow): RegressionSelectionResponse {
  const mode: RegressionSelectionMode = row.mode === 'full' ? 'full' : 'smart';
  return {
    id: row.id,
    selectionId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    requestedBy: row.requested_by,
    mode,
    baseRef: row.base_ref,
    headRef: row.head_ref,
    changedFiles: Array.isArray(row.changed_files) ? row.changed_files : [],
    changedFunctions: Array.isArray(row.changed_functions) ? row.changed_functions : [],
    dependencyMap: row.dependency_map ?? {
      impactedFiles: [],
      impactedEndpoints: [],
      impactedSymbols: [],
      graphStats: {
        nodesCount: 0,
        edgesCount: 0,
        maxDepthUsed: 0,
        directMatches: 0,
        transitiveMatches: 0,
      },
    },
    selectedTests: Array.isArray(row.selected_tests) ? row.selected_tests : [],
    fullSuiteTests: Array.isArray(row.full_suite_tests) ? row.full_suite_tests : [],
    rationale: row.rationale ?? '',
    summary: row.summary ?? {
      changedFilesCount: 0,
      changedFunctionsCount: 0,
      impactedFilesCount: 0,
      selectedTestsCount: 0,
      fullSuiteCount: 0,
      skippedTestsCount: 0,
      estimatedSavingsPercent: 0,
      detectedDomains: [],
    },
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class RegressionService {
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

  async createSelection(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<RegressionSelectionResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot run regression selection');
    }

    const parsed = createRegressionSelectionSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid regression selection request',
        errors: details,
      });
    }

    const input = parsed.data;
    const baseRef = input.baseRef ?? repo.default_branch ?? 'main';

    const branchesRes = await this.database.query<BranchRow>(
      `SELECT name, head_sha
       FROM repository_branches
       WHERE repository_id = $1 AND organization_id = $2`,
      [repo.id, repo.organization_id],
    );
    const branchByName = new Map(branchesRes.rows.map((b) => [b.name, b]));
    const headRef =
      input.headRef ??
      branchesRes.rows.find((b) => b.name !== baseRef)?.name ??
      baseRef;

    const commitsRes = await this.database.query<CommitRow>(
      `SELECT sha, branch, message, added_files, modified_files, removed_files, changed_files, committed_at
       FROM repository_commits
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY committed_at DESC NULLS LAST, created_at DESC
       LIMIT 100`,
      [repo.id, repo.organization_id],
    );

    const analysisRes = await this.database.query<AnalysisRow>(
      `SELECT id, functions, classes, endpoints, dependencies
       FROM repository_analyses
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [repo.id, repo.organization_id],
    );
    const latestAnalysis = analysisRes.rows[0] ?? null;

    let graphNodes: GraphNodeRecord[] = [];
    let graphEdges: GraphEdgeRecord[] = [];
    if (latestAnalysis) {
      const [nodesRes, edgesRes] = await Promise.all([
        this.database.query<CodeNodeRow>(
          `SELECT id, node_type, name, qualified_name, file_path
           FROM code_nodes
           WHERE analysis_id = $1 AND repository_id = $2 AND organization_id = $3`,
          [latestAnalysis.id, repo.id, repo.organization_id],
        ),
        this.database.query<CodeEdgeRow>(
          `SELECT source_node_id, target_node_id, edge_type
           FROM code_edges
           WHERE analysis_id = $1 AND repository_id = $2 AND organization_id = $3`,
          [latestAnalysis.id, repo.id, repo.organization_id],
        ),
      ]);
      graphNodes = nodesRes.rows.map((n) => ({
        id: n.id,
        nodeType: n.node_type,
        name: n.name,
        qualifiedName: n.qualified_name,
        filePath: n.file_path,
      }));
      graphEdges = edgesRes.rows.map((e) => ({
        sourceNodeId: e.source_node_id,
        targetNodeId: e.target_node_id,
        edgeType: e.edge_type,
      }));
    }

    // Collect previously failed test file paths / names from recent executions
    const failedTargets = new Set<string>();
    const execRes = await this.database.query<ExecutionResultRow>(
      `SELECT test_results
       FROM test_executions
       WHERE repository_id = $1 AND organization_id = $2 AND status = 'failed'
       ORDER BY created_at DESC
       LIMIT 10`,
      [repo.id, repo.organization_id],
    );
    for (const row of execRes.rows) {
      if (!Array.isArray(row.test_results)) continue;
      for (const item of row.test_results) {
        if (item.status === 'failed' || item.status === 'error') {
          if (item.file) failedTargets.add(item.file.trim());
          if (item.name) failedTargets.add(item.name.trim());
        }
      }
    }

    // Collect candidate tests from saved tests, generated tests, and request payload
    const candidateTests: CandidateTestRecord[] = [];
    if (input.includeSavedTests) {
      const savedRes = await this.database.query<SavedTestRow>(
        `SELECT id, test_case_id, category, title, file_path, target_symbol
         FROM repository_saved_tests
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 200`,
        [repo.id, repo.organization_id],
      );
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
    }

    if (input.includeGeneratedTests) {
      const genRes = await this.database.query<GenerationTestRow>(
        `SELECT generated_tests
         FROM test_generations
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 5`,
        [repo.id, repo.organization_id],
      );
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
    }

    for (const [idx, manual] of (input.candidateTests ?? []).entries()) {
      candidateTests.push({
        id: manual.id ?? `manual-${idx + 1}`,
        target: manual.target,
        name: manual.name ?? manual.target,
        category: manual.category ?? 'regression',
        sourceFile: manual.sourceFile,
        sourceType: 'manual',
        tags: manual.tags,
        previouslyFailed:
          manual.previouslyFailed ??
          (failedTargets.has(manual.target) || (manual.name ? failedTargets.has(manual.name) : false)),
      });
    }

    // T071: Commit-vs-base comparison & changed function identification
    const diff = compareCommitToBase({
      baseRef,
      headRef,
      baseSha: branchByName.get(baseRef)?.head_sha ?? null,
      headSha: branchByName.get(headRef)?.head_sha ?? null,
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
      explicitChangedFiles: input.changedFiles,
      functions: Array.isArray(latestAnalysis?.functions) ? latestAnalysis.functions : [],
      classes: Array.isArray(latestAnalysis?.classes) ? latestAnalysis.classes : [],
      endpoints: Array.isArray(latestAnalysis?.endpoints) ? latestAnalysis.endpoints : [],
    });

    // T072: Knowledge graph dependency analysis & changed-code-to-test mapping
    const mapping = mapChangedCodeToTests({
      changedFiles: diff.changedFilePaths,
      nodes: graphNodes,
      edges: graphEdges,
      dependencies: Array.isArray(latestAnalysis?.dependencies) ? latestAnalysis.dependencies : [],
      candidateTests,
      maxDepth: input.maxDepth,
    });

    // T074: Prioritize full suite of known tests against changed files/symbols/endpoints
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

    const fullSuiteTests: SelectedRegressionTest[] = prioritization.prioritizedTests.map((pt) => {
      const mapped = mappedByTarget.get(pt.target);
      const meta = metaByTarget.get(pt.target);
      const isSmartSelected =
        Boolean(mapped) || pt.priorityScore >= 35 || Boolean(meta?.previouslyFailed);
      const selectionReason = mapped
        ? mapped.rationale
        : pt.priorityScore >= 35
          ? `Prioritized (${pt.tier}, score ${pt.priorityScore}): ${pt.reasons.join('; ')}.`
          : meta?.previouslyFailed
            ? 'Previously failed on a recent execution run.'
            : 'Included in full-suite regression coverage.';

      return {
        id: pt.id,
        target: pt.target,
        name: pt.name,
        category: pt.category,
        sourceType: meta?.sourceType ?? 'manual',
        sourceFile: meta?.sourceFile,
        selected: input.mode === 'full' ? true : isSmartSelected,
        selectionReason,
        dependencyPath: mapped?.dependencyPath ?? [],
        depth: mapped?.depth ?? null,
        priorityScore: pt.priorityScore,
        tier: pt.tier,
        rank: pt.rank,
        reasons: pt.reasons,
      };
    });

    let selectedTests =
      input.mode === 'full'
        ? fullSuiteTests
        : fullSuiteTests.filter((t) => t.selected);

    if (input.mode === 'smart' && selectedTests.length === 0 && fullSuiteTests.length > 0) {
      // Safe fallback when diff has no direct graph hits: keep top prioritized tests
      selectedTests = fullSuiteTests.slice(0, Math.min(3, fullSuiteTests.length)).map((t) => ({
        ...t,
        selected: true,
        selectionReason:
          'No direct knowledge-graph link found; retained top prioritized baseline tests.',
      }));
    }

    if (input.maxResults && input.maxResults > 0) {
      selectedTests = selectedTests.slice(0, input.maxResults);
    }

    const fullSuiteCount = fullSuiteTests.length;
    const selectedTestsCount = selectedTests.length;
    const skippedTestsCount = Math.max(0, fullSuiteCount - selectedTestsCount);
    const estimatedSavingsPercent =
      fullSuiteCount > 0 ? Math.round((skippedTestsCount / fullSuiteCount) * 100) : 0;

    const rationale =
      input.mode === 'full'
        ? `Full-suite mode selected all ${selectedTestsCount} known test(s) comparing ${headRef} against ${baseRef} (${diff.summary.totalChangedFiles} changed file(s), ${diff.summary.totalChangedFunctions} changed symbol(s)). Smart ranking is preserved for execution order.`
        : `Smart mode selected ${selectedTestsCount} of ${fullSuiteCount} test(s) comparing ${headRef} against ${baseRef} based on ${diff.summary.totalChangedFiles} changed file(s), ${diff.summary.totalChangedFunctions} changed symbol(s), ${mapping.graphStats.directMatches} direct graph match(es), and ${mapping.graphStats.transitiveMatches} transitive match(es).${estimatedSavingsPercent > 0 ? ` Estimated ${estimatedSavingsPercent}% suite reduction with full-suite override available.` : ''}`;

    const dependencyMap: RegressionDependencyMap = {
      impactedFiles: mapping.impactedFiles,
      impactedEndpoints: mapping.impactedEndpoints,
      impactedSymbols: mapping.impactedSymbols,
      graphStats: mapping.graphStats,
    };

    const summary: RegressionSelectionSummary = {
      changedFilesCount: diff.summary.totalChangedFiles,
      changedFunctionsCount: diff.summary.totalChangedFunctions,
      impactedFilesCount: mapping.impactedFiles.length,
      selectedTestsCount,
      fullSuiteCount,
      skippedTestsCount,
      estimatedSavingsPercent,
      detectedDomains: prioritization.detectedDomains,
    };

    const insertRes = await this.database.query<RegressionSelectionRow>(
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
       RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        latestAnalysis?.id ?? null,
        actorUserId,
        input.mode,
        baseRef,
        headRef,
        JSON.stringify(diff.changedFiles),
        JSON.stringify(diff.changedFunctions),
        JSON.stringify(dependencyMap),
        JSON.stringify(selectedTests),
        JSON.stringify(fullSuiteTests),
        rationale,
        JSON.stringify(summary),
        JSON.stringify(prioritization),
      ],
    );

    return toResponse(insertRes.rows[0]);
  }

  async listSelections(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<{ repositoryId: string; selections: RegressionSelectionResponse[] }> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const res = await this.database.query<RegressionSelectionRow>(
      `SELECT *
       FROM regression_selections
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 25`,
      [repo.id, repo.organization_id],
    );
    return {
      repositoryId: repo.id,
      selections: res.rows.map(toResponse),
    };
  }

  async getSelection(
    actorUserId: string,
    rawRepositoryId: string,
    rawSelectionId: string,
  ): Promise<RegressionSelectionResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const selectionId = assertValidOrganizationId(rawSelectionId);
    const res = await this.database.query<RegressionSelectionRow>(
      `SELECT *
       FROM regression_selections
       WHERE id = $1 AND repository_id = $2 AND organization_id = $3
       LIMIT 1`,
      [selectionId, repo.id, repo.organization_id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Regression selection not found');
    }
    return toResponse(row);
  }
}
