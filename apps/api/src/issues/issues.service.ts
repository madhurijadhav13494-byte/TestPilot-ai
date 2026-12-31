import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import type {
  ExecutionStackTrace,
  ExecutionTestCaseResult,
} from '../execution/execution.types';
import { OrganizationsService } from '../organizations';
import { NotificationsService } from '../reports/notifications';
import { detectDependencyVulnerabilities } from './dependencies';
import {
  listIssuesQuerySchema,
  runFailureAnalysisSchema,
  updateIssueStatusSchema,
} from './issues.schemas';
import type {
  FailureAnalysisResponse,
  IssueEvidence,
  IssueKind,
  IssueListResponse,
  IssueReport,
  IssueSeverity,
  IssueSource,
  IssueStatus,
  RawIssueFinding,
} from './issues.types';
import { buildIssueDrafts, summarizeIssueReports } from './reports';
import { analyzeRuntimeFailures } from './runtime';
import { detectStaticIssues } from './static';

interface ExecutionRow {
  id: string;
  organization_id: string;
  repository_id: string;
  framework: string;
  status: string;
  error: string | null;
  logs: string[];
  test_results: ExecutionTestCaseResult[];
  stack_traces: ExecutionStackTrace[];
}

interface IssueRow {
  id: string;
  organization_id: string;
  repository_id: string;
  execution_id: string | null;
  title: string;
  description: string;
  source: string;
  category: string;
  kind: string;
  severity: string;
  file_path: string;
  line_start: number | null;
  line_end: number | null;
  reproduction: string;
  evidence: IssueEvidence[];
  remediation: string;
  confidence: string | number;
  status: string;
  classification_rationale: string;
  metadata: Record<string, unknown>;
  created_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapIssueRow(row: IssueRow): IssueReport {
  return {
    id: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    executionId: row.execution_id,
    title: row.title,
    description: row.description,
    source: row.source as IssueSource,
    category: row.category,
    kind: row.kind as IssueKind,
    severity: row.severity as IssueSeverity,
    filePath: row.file_path,
    lineStart: row.line_start,
    lineEnd: row.line_end,
    reproduction: row.reproduction,
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    remediation: row.remediation,
    confidence: Number(row.confidence),
    status: row.status as IssueStatus,
    classificationRationale: row.classification_rationale,
    metadata: row.metadata ?? {},
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

@Injectable()
export class IssuesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async runFailureAnalysis(
    actorUserId: string,
    rawExecutionId: string,
    rawInput: unknown = {},
  ): Promise<FailureAnalysisResponse> {
    const executionId = assertValidOrganizationId(rawExecutionId);
    const parsed = runFailureAnalysisSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid failure analysis payload',
      });
    }

    const execRes = await this.database.query<ExecutionRow>(
      `SELECT id, organization_id, repository_id, framework, status, error, logs, test_results, stack_traces
       FROM test_executions
       WHERE id = $1
       LIMIT 1`,
      [executionId],
    );
    const execution = execRes.rows[0];
    if (!execution) {
      throw new NotFoundException('Test execution not found');
    }

    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      execution.organization_id,
    );
    if (membership.role === 'viewer') {
      throw new ForbiddenException('Viewers cannot trigger failure analysis');
    }

    const logs = Array.isArray(execution.logs) ? execution.logs : [];
    const testResults = Array.isArray(execution.test_results) ? execution.test_results : [];
    const stackTraces = Array.isArray(execution.stack_traces) ? execution.stack_traces : [];

    const findings: RawIssueFinding[] = [];

    // 1. Runtime failure analysis (T065)
    findings.push(
      ...analyzeRuntimeFailures({
        executionId: execution.id,
        framework: execution.framework,
        status: execution.status,
        error: execution.error,
        logs,
        testResults,
        stackTraces,
        slowTestThresholdMs: parsed.data.slowTestThresholdMs,
      }),
    );

    // 2. Static issue detection (T064)
    if (parsed.data.sourceFiles && parsed.data.sourceFiles.length > 0) {
      findings.push(...detectStaticIssues(parsed.data.sourceFiles));
    }

    // 3. Dependency vulnerability detection (T066)
    if (parsed.data.dependencies && parsed.data.dependencies.length > 0) {
      findings.push(...detectDependencyVulnerabilities(parsed.data.dependencies));
    }

    // 4. Classification (T069) + Report building (T068)
    const drafts = buildIssueDrafts(findings);

    if (parsed.data.replaceExisting) {
      await this.database.query(
        `DELETE FROM detected_issues WHERE execution_id = $1 AND organization_id = $2`,
        [execution.id, execution.organization_id],
      );
    }

    const persisted: IssueReport[] = [];
    for (const draft of drafts) {
      const insertRes = await this.database.query<IssueRow>(
        `INSERT INTO detected_issues (
           organization_id, repository_id, execution_id,
           title, description, source, category, kind, severity,
           file_path, line_start, line_end, reproduction, evidence,
           remediation, confidence, status, classification_rationale,
           metadata, created_by
         )
         VALUES (
           $1, $2, $3,
           $4, $5, $6, $7, $8, $9,
           $10, $11, $12, $13, $14::jsonb,
           $15, $16, $17, $18,
           $19::jsonb, $20
         )
         RETURNING *`,
        [
          execution.organization_id,
          execution.repository_id,
          execution.id,
          draft.title,
          draft.description,
          draft.source,
          draft.category,
          draft.kind,
          draft.severity,
          draft.filePath,
          draft.lineStart,
          draft.lineEnd,
          draft.reproduction,
          JSON.stringify(draft.evidence),
          draft.remediation,
          draft.confidence,
          draft.status,
          draft.classificationRationale,
          JSON.stringify(draft.metadata),
          actorUserId,
        ],
      );
      if (insertRes.rows[0]) {
        const mapped = mapIssueRow(insertRes.rows[0]);
        persisted.push(mapped);
        if (this.notificationsService && mapped.severity === 'critical') {
          try {
            await this.notificationsService.notifyCriticalIssue({
              organizationId: mapped.organizationId,
              repositoryId: mapped.repositoryId,
              executionId: mapped.executionId,
              issueId: mapped.id,
              title: mapped.title,
              category: mapped.category,
              filePath: mapped.filePath,
              remediation: mapped.remediation,
            });
          } catch {
            // Do not fail failure analysis if notification dispatch errors
          }
        }
      }
    }

    return {
      executionId: execution.id,
      repositoryId: execution.repository_id,
      organizationId: execution.organization_id,
      analyzedAt: new Date().toISOString(),
      summary: summarizeIssueReports(persisted),
      issues: persisted,
    };
  }

  async listIssues(
    actorUserId: string,
    rawQuery: Record<string, unknown> = {},
  ): Promise<IssueListResponse> {
    const parsed = listIssuesQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid issue filter query',
      });
    }

    const filters = parsed.data;
    if (filters.repositoryId) {
      const repoRes = await this.database.query<{ id: string; organization_id: string }>(
        `SELECT id, organization_id FROM repositories WHERE id = $1 LIMIT 1`,
        [filters.repositoryId],
      );
      const repo = repoRes.rows[0];
      if (!repo) {
        throw new NotFoundException('Repository not found');
      }
      await this.organizationsService.requireMembershipOrNotFound(
        actorUserId,
        repo.organization_id,
      );
    }

    if (filters.executionId) {
      const execRes = await this.database.query<{ id: string; organization_id: string }>(
        `SELECT id, organization_id FROM test_executions WHERE id = $1 LIMIT 1`,
        [filters.executionId],
      );
      const exec = execRes.rows[0];
      if (!exec) {
        throw new NotFoundException('Test execution not found');
      }
      await this.organizationsService.requireMembershipOrNotFound(
        actorUserId,
        exec.organization_id,
      );
    }

    const params: unknown[] = [actorUserId];
    const conditions: string[] = [
      `EXISTS (SELECT 1 FROM organization_members om WHERE om.organization_id = di.organization_id AND om.user_id = $1)`,
    ];

    if (filters.severity) {
      params.push(filters.severity);
      conditions.push(`di.severity = $${params.length}`);
    }
    if (filters.kind) {
      params.push(filters.kind);
      conditions.push(`di.kind = $${params.length}`);
    }
    if (filters.file) {
      params.push(`%${filters.file.toLowerCase()}%`);
      conditions.push(`LOWER(di.file_path) LIKE $${params.length}`);
    }
    if (filters.source) {
      params.push(filters.source);
      conditions.push(`di.source = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`di.status = $${params.length}`);
    }
    if (filters.repositoryId) {
      params.push(filters.repositoryId);
      conditions.push(`di.repository_id = $${params.length}`);
    }
    if (filters.executionId) {
      params.push(filters.executionId);
      conditions.push(`di.execution_id = $${params.length}`);
    }

    const res = await this.database.query<IssueRow>(
      `SELECT di.*
       FROM detected_issues di
       WHERE ${conditions.join(' AND ')}
       ORDER BY
         CASE di.kind WHEN 'confirmed_failure' THEN 0 ELSE 1 END,
         CASE di.severity
           WHEN 'critical' THEN 0
           WHEN 'high' THEN 1
           WHEN 'medium' THEN 2
           WHEN 'low' THEN 3
           ELSE 4
         END,
         di.created_at DESC
       LIMIT 200`,
      params,
    );

    const issues = res.rows.map(mapIssueRow);
    return {
      total: issues.length,
      filters,
      issues,
    };
  }

  async getIssue(actorUserId: string, rawIssueId: string): Promise<IssueReport> {
    const issueId = assertValidOrganizationId(rawIssueId);
    const res = await this.database.query<IssueRow>(
      `SELECT * FROM detected_issues WHERE id = $1 LIMIT 1`,
      [issueId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Issue not found');
    }

    await this.organizationsService.requireMembershipOrNotFound(actorUserId, row.organization_id);
    return mapIssueRow(row);
  }

  async updateIssueStatus(
    actorUserId: string,
    rawIssueId: string,
    rawInput: unknown,
  ): Promise<IssueReport> {
    const issueId = assertValidOrganizationId(rawIssueId);
    const parsed = updateIssueStatusSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Invalid issue status payload',
      });
    }

    const existingRes = await this.database.query<IssueRow>(
      `SELECT * FROM detected_issues WHERE id = $1 LIMIT 1`,
      [issueId],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundException('Issue not found');
    }

    const membership = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      existing.organization_id,
    );
    if (membership.role === 'viewer') {
      throw new ForbiddenException('Viewers cannot update issue status');
    }

    const updatedRes = await this.database.query<IssueRow>(
      `UPDATE detected_issues SET status = $2 WHERE id = $1 RETURNING *`,
      [issueId, parsed.data.status],
    );
    return mapIssueRow(updatedRes.rows[0]);
  }
}
