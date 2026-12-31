import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, type ReleasableClient } from '../../common/database';
import { assertValidOrganizationId } from '../../common/rbac';
import { OrganizationsService } from '../../organizations';
import { graphSearchQuerySchema } from '../analysis.schemas';
import type {
  CallGraphEdge,
  CodeEdgeSummary,
  CodeEdgeType,
  CodeNodeSummary,
  CodeNodeType,
  GraphSearchResponse,
  IdentifiedEndpoint,
  IdentifiedModel,
  ModuleDependencyEdge,
  ParsedClass,
  ParsedFunction,
} from '../analysis.types';
import { detectLanguageForFile, isTestFilePath } from '../detect';

interface CodeNodeRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string;
  node_type: string;
  name: string;
  qualified_name: string;
  file_path: string;
  line_start: number | null;
  line_end: number | null;
  language: string | null;
  metadata: Record<string, unknown> | null;
}

interface CodeEdgeRow {
  id: string;
  organization_id: string;
  repository_id: string;
  analysis_id: string;
  source_node_id: string;
  target_node_id: string;
  edge_type: string;
  metadata: Record<string, unknown> | null;
}

export interface PersistGraphInput {
  organizationId: string;
  repositoryId: string;
  analysisId: string;
  filePaths: string[];
  functions: ParsedFunction[];
  classes: ParsedClass[];
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
  dependencies: ModuleDependencyEdge[];
  callGraph?: CallGraphEdge[];
}

function toNodeSummary(row: CodeNodeRow): CodeNodeSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    nodeType: row.node_type as CodeNodeType,
    name: row.name,
    qualifiedName: row.qualified_name,
    filePath: row.file_path,
    lineStart: row.line_start,
    lineEnd: row.line_end,
    language: row.language,
    metadata: row.metadata ?? {},
  };
}

function toEdgeSummary(row: CodeEdgeRow): CodeEdgeSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    analysisId: row.analysis_id,
    sourceNodeId: row.source_node_id,
    targetNodeId: row.target_node_id,
    edgeType: row.edge_type as CodeEdgeType,
    metadata: row.metadata ?? {},
  };
}

@Injectable()
export class KnowledgeGraphService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async persistGraph(
    client: ReleasableClient,
    input: PersistGraphInput,
  ): Promise<{ nodesCount: number; edgesCount: number }> {
    const fileNodeIds = new Map<string, string>();
    const functionNodeIds = new Map<string, string>();
    const functionNodeIdsByName = new Map<string, string>();
    const moduleNodeIds = new Map<string, string>();
    let nodesCount = 0;
    let edgesCount = 0;

    const insertNode = async (node: {
      nodeType: CodeNodeType;
      name: string;
      qualifiedName: string;
      filePath: string;
      lineStart?: number | null;
      lineEnd?: number | null;
      language?: string | null;
      metadata?: Record<string, unknown>;
    }): Promise<string> => {
      const res = await client.query<{ id: string }>(
        `INSERT INTO code_nodes (
           organization_id, repository_id, analysis_id, node_type, name, qualified_name,
           file_path, line_start, line_end, language, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
         RETURNING id`,
        [
          input.organizationId,
          input.repositoryId,
          input.analysisId,
          node.nodeType,
          node.name.slice(0, 255),
          node.qualifiedName.slice(0, 512),
          node.filePath.slice(0, 512),
          node.lineStart ?? null,
          node.lineEnd ?? null,
          node.language ?? null,
          JSON.stringify(node.metadata ?? {}),
        ],
      );
      nodesCount += 1;
      return res.rows[0].id;
    };

    const insertEdge = async (
      sourceNodeId: string,
      targetNodeId: string,
      edgeType: CodeEdgeType,
      metadata: Record<string, unknown> = {},
    ): Promise<void> => {
      await client.query(
        `INSERT INTO code_edges (
           organization_id, repository_id, analysis_id, source_node_id, target_node_id,
           edge_type, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          input.organizationId,
          input.repositoryId,
          input.analysisId,
          sourceNodeId,
          targetNodeId,
          edgeType,
          JSON.stringify(metadata),
        ],
      );
      edgesCount += 1;
    };

    for (const filePath of input.filePaths) {
      const name = filePath.split('/').pop() ?? filePath;
      const language = detectLanguageForFile(filePath);
      const nodeId = await insertNode({
        nodeType: 'file',
        name,
        qualifiedName: filePath,
        filePath,
        language,
      });
      fileNodeIds.set(filePath, nodeId);

      if (isTestFilePath(filePath)) {
        const testNodeId = await insertNode({
          nodeType: 'test',
          name,
          qualifiedName: `test:${filePath}`,
          filePath,
          language,
          metadata: { kind: 'test_file' },
        });
        await insertEdge(nodeId, testNodeId, 'contains', { kind: 'test_suite' });
      }
    }

    for (const fn of input.functions) {
      const fnNodeId = await insertNode({
        nodeType: 'function',
        name: fn.name,
        qualifiedName: `${fn.filePath}#${fn.name}`,
        filePath: fn.filePath,
        lineStart: fn.lineStart,
        lineEnd: fn.lineEnd,
        language: fn.language,
        metadata: {
          params: fn.params,
          signature: fn.signature ?? null,
          isAsync: fn.isAsync,
          isExported: fn.isExported,
          cyclomaticComplexity: fn.cyclomaticComplexity,
        },
      });
      functionNodeIds.set(`${fn.filePath}#${fn.name}`, fnNodeId);
      if (!functionNodeIdsByName.has(fn.name)) {
        functionNodeIdsByName.set(fn.name, fnNodeId);
      }
      const parentId = fileNodeIds.get(fn.filePath);
      if (parentId) {
        await insertEdge(parentId, fnNodeId, 'contains');
      }
    }

    for (const call of input.callGraph ?? []) {
      const callerId =
        functionNodeIds.get(`${call.filePath}#${call.caller}`) ??
        functionNodeIdsByName.get(call.caller);
      const calleeId =
        functionNodeIds.get(`${call.filePath}#${call.callee}`) ??
        functionNodeIdsByName.get(call.callee);
      if (callerId && calleeId && callerId !== calleeId) {
        await insertEdge(callerId, calleeId, 'calls', {
          filePath: call.filePath,
          line: call.line,
          language: call.language,
        });
      }
    }

    for (const cls of input.classes) {
      const clsNodeId = await insertNode({
        nodeType: 'class',
        name: cls.name,
        qualifiedName: `${cls.filePath}#${cls.name}`,
        filePath: cls.filePath,
        lineStart: cls.lineStart,
        lineEnd: cls.lineEnd,
        language: cls.language,
        metadata: {
          extendsName: cls.extendsName,
          methods: cls.methods,
          isExported: cls.isExported,
        },
      });
      const parentId = fileNodeIds.get(cls.filePath);
      if (parentId) {
        await insertEdge(parentId, clsNodeId, 'contains');
      }
    }

    for (const ep of input.endpoints) {
      const epName = `${ep.method} ${ep.path}`;
      const epNodeId = await insertNode({
        nodeType: 'endpoint',
        name: epName,
        qualifiedName: `${ep.filePath}#${epName}`,
        filePath: ep.filePath,
        lineStart: ep.line,
        lineEnd: ep.line,
        language: detectLanguageForFile(ep.filePath),
        metadata: {
          method: ep.method,
          path: ep.path,
          handler: ep.handler,
          framework: ep.framework,
        },
      });
      const parentId = fileNodeIds.get(ep.filePath);
      if (parentId) {
        await insertEdge(parentId, epNodeId, 'exposes');
      }
    }

    for (const model of input.models) {
      const modelNodeId = await insertNode({
        nodeType: 'model',
        name: model.name,
        qualifiedName: `${model.filePath}#model:${model.name}`,
        filePath: model.filePath,
        lineStart: model.line,
        lineEnd: model.line,
        language: detectLanguageForFile(model.filePath),
        metadata: {
          kind: model.kind,
          fields: model.fields,
        },
      });
      const parentId = fileNodeIds.get(model.filePath);
      if (parentId) {
        await insertEdge(parentId, modelNodeId, 'uses_model');
      }
    }

    for (const dep of input.dependencies) {
      const fromId = fileNodeIds.get(dep.fromFile);
      if (!fromId) continue;

      let targetId: string | undefined;
      if (dep.isInternal && dep.resolvedPath) {
        targetId = input.filePaths.find(
          (p) =>
            p === dep.resolvedPath ||
            p.startsWith(`${dep.resolvedPath}.`) ||
            p === `${dep.resolvedPath}/index.ts` ||
            p === `${dep.resolvedPath}/index.js`,
        )
          ? fileNodeIds.get(
              input.filePaths.find(
                (p) =>
                  p === dep.resolvedPath ||
                  p.startsWith(`${dep.resolvedPath}.`) ||
                  p === `${dep.resolvedPath}/index.ts` ||
                  p === `${dep.resolvedPath}/index.js`,
              )!,
            )
          : undefined;
      }

      if (!targetId) {
        targetId = moduleNodeIds.get(dep.toModule);
        if (!targetId) {
          targetId = await insertNode({
            nodeType: 'module',
            name: dep.toModule,
            qualifiedName: `module:${dep.toModule}`,
            filePath: dep.toModule,
            metadata: { isInternal: dep.isInternal },
          });
          moduleNodeIds.set(dep.toModule, targetId);
        }
      }

      await insertEdge(fromId, targetId, dep.isInternal ? 'depends_on' : 'imports', {
        specifier: dep.toModule,
      });
    }

    return { nodesCount, edgesCount };
  }

  async searchGraph(
    actorUserId: string,
    rawRepositoryId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<GraphSearchResponse> {
    const repositoryId = assertValidOrganizationId(rawRepositoryId);
    const repoRes = await this.database.query<{ id: string; organization_id: string }>(
      `SELECT id, organization_id FROM repositories WHERE id = $1 LIMIT 1`,
      [repositoryId],
    );
    const repo = repoRes.rows[0];
    if (!repo) {
      throw new NotFoundException('Repository not found');
    }

    await this.organizationsService.requireMembershipOrNotFound(actorUserId, repo.organization_id);

    const parsed = graphSearchQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid graph search query',
      });
    }

    const { q, nodeType, language, analysisId, limit } = parsed.data;
    const params: unknown[] = [repo.id, repo.organization_id];
    const conditions = ['repository_id = $1', 'organization_id = $2'];

    let resolvedAnalysisId = analysisId;
    if (!resolvedAnalysisId) {
      const latestRes = await this.database.query<{ id: string }>(
        `SELECT id FROM repository_analyses
         WHERE repository_id = $1 AND organization_id = $2
         ORDER BY created_at DESC
         LIMIT 1`,
        [repo.id, repo.organization_id],
      );
      resolvedAnalysisId = latestRes.rows[0]?.id;
    }

    if (resolvedAnalysisId) {
      params.push(resolvedAnalysisId);
      conditions.push(`analysis_id = $${params.length}`);
    }

    if (q) {
      params.push(`%${q.toLowerCase()}%`);
      const idx = params.length;
      conditions.push(
        `(LOWER(name) LIKE $${idx} OR LOWER(qualified_name) LIKE $${idx} OR LOWER(file_path) LIKE $${idx})`,
      );
    }

    if (nodeType) {
      params.push(nodeType);
      conditions.push(`node_type = $${params.length}`);
    }

    if (language) {
      params.push(language.toLowerCase());
      conditions.push(`LOWER(language) = $${params.length}`);
    }

    params.push(limit);
    const nodesRes = await this.database.query<CodeNodeRow>(
      `SELECT id, organization_id, repository_id, analysis_id, node_type, name, qualified_name,
              file_path, line_start, line_end, language, metadata
       FROM code_nodes
       WHERE ${conditions.join(' AND ')}
       ORDER BY node_type ASC, name ASC
       LIMIT $${params.length}`,
      params,
    );

    const nodes = nodesRes.rows.map(toNodeSummary);
    let edges: CodeEdgeSummary[] = [];

    if (nodes.length > 0) {
      const nodeIds = nodes.map((n) => n.id);
      const edgesRes = await this.database.query<CodeEdgeRow>(
        `SELECT id, organization_id, repository_id, analysis_id, source_node_id, target_node_id,
                edge_type, metadata
         FROM code_edges
         WHERE repository_id = $1
           AND organization_id = $2
           AND (source_node_id = ANY($3::uuid[]) OR target_node_id = ANY($3::uuid[]))
         LIMIT 200`,
        [repo.id, repo.organization_id, nodeIds],
      );
      edges = edgesRes.rows.map(toEdgeSummary);
    }

    return {
      repositoryId: repo.id,
      query: q,
      nodeType: nodeType ?? null,
      language: language ?? null,
      totalNodes: nodes.length,
      nodes,
      edges,
    };
  }
}
