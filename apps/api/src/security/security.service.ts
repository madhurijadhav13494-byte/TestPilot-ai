import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import { assertValidOrganizationId } from '../common/rbac';
import { OrganizationsService } from '../organizations';
import {
  ALL_SECURITY_SCANNERS,
  getSecurityAdapter,
  listSecurityScannerDescriptors,
  type EnabledSecurityScanner,
} from './adapters';
import {
  SECURITY_CHECK_AREAS,
  sortFindingsBySeverity,
  type SecurityFinding,
  type SecurityFindingCategory,
  type SecurityFindingKind,
  type SecurityScannerName,
  type SecuritySeverity,
} from './findings';
import {
  evaluateSecurityExecutionPolicy,
  type SecurityEnvironment,
  type SecurityExecutionPolicyDecision,
} from './policy';
import {
  createSecurityScanSchema,
  securityFindingsFilterSchema,
} from './security.schemas';
import type {
  SecurityCheckCoverageItem,
  SecurityFindingsResponse,
  SecurityReport,
  SecurityScanListResponse,
  SecurityScanResponse,
  SecurityScanStatus,
  SecurityScanSummary,
  SecurityScannerResult,
} from './security.types';

interface SecurityScanRow {
  id: string;
  organization_id: string;
  repository_id: string;
  triggered_by: string | null;
  environment: string;
  target_url: string | null;
  branch: string;
  commit_sha: string | null;
  status: string;
  scanners: string[] | null;
  policy: SecurityExecutionPolicyDecision | null;
  summary: SecurityScanSummary | null;
  report: Partial<SecurityReport> | null;
  error: string | null;
  started_at: Date | string;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface SecurityFindingRow {
  id: string;
  scan_id: string;
  scanner: string;
  category: string;
  kind: string;
  severity: string;
  title: string;
  description: string;
  file_path: string;
  line_start: number | null;
  line_end: number | null;
  reproduction: string;
  evidence: string[] | null;
  remediation: string;
  confidence: number | string;
  rule_id: string | null;
  cve_id: string | null;
  metadata: Record<string, unknown> | null;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function summarizeFindings(findings: SecurityFinding[]): SecurityScanSummary {
  const bySeverity: Record<SecuritySeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  const byCategory: Partial<Record<SecurityFindingCategory, number>> = {};
  const byScanner: Record<string, number> = {};
  let confirmedCount = 0;
  let aiPotentialCount = 0;

  for (const f of findings) {
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
    byScanner[f.scanner] = (byScanner[f.scanner] ?? 0) + 1;
    if (f.kind === 'confirmed_failure') confirmedCount += 1;
    else aiPotentialCount += 1;
  }

  const rawScore =
    bySeverity.critical * 30 +
    bySeverity.high * 15 +
    bySeverity.medium * 7 +
    bySeverity.low * 2;
  const riskScore = Math.min(100, rawScore);

  return {
    totalFindings: findings.length,
    confirmedCount,
    aiPotentialCount,
    bySeverity,
    byCategory,
    byScanner,
    riskScore,
  };
}

function buildScannerResults(
  enabledScanners: EnabledSecurityScanner[],
  status: SecurityScanStatus,
  findings: SecurityFinding[],
): SecurityScannerResult[] {
  const enabledSet = new Set<EnabledSecurityScanner>(enabledScanners);
  const descriptors = listSecurityScannerDescriptors();
  return descriptors.map((desc) => {
    const scannerFindings = findings.filter((f) => f.scanner === desc.name);
    const scannerStatus: SecurityScannerResult['status'] = !enabledSet.has(desc.name)
      ? 'skipped'
      : status === 'blocked'
        ? 'blocked'
        : 'completed';
    return {
      scanner: desc.name,
      status: scannerStatus,
      command: desc.command,
      description: desc.description,
      categoriesCovered: desc.categoriesCovered,
      findingsCount: scannerFindings.length,
    };
  });
}

function buildCheckCoverage(
  enabledScanners: EnabledSecurityScanner[],
  status: SecurityScanStatus,
  findings: SecurityFinding[],
): SecurityCheckCoverageItem[] {
  const enabledSet = new Set<EnabledSecurityScanner>(enabledScanners);
  return SECURITY_CHECK_AREAS.map((area) => {
    const matching = findings.filter((f) => area.categories.includes(f.category));
    const confirmedCount = matching.filter((f) => f.kind === 'confirmed_failure').length;
    const aiPotentialCount = matching.filter((f) => f.kind === 'ai_potential').length;
    const checked =
      status !== 'blocked' && area.scanners.some((scanner) => enabledSet.has(scanner));
    return {
      key: area.key,
      label: area.label,
      checked,
      scanners: [...area.scanners],
      findingsCount: matching.length,
      confirmedCount,
      aiPotentialCount,
    };
  });
}

function buildSecurityReport(
  scanId: string,
  status: SecurityScanStatus,
  policy: SecurityExecutionPolicyDecision,
  summary: SecurityScanSummary,
  findings: SecurityFinding[],
  scannerResults: SecurityScannerResult[],
  checkCoverage: SecurityCheckCoverageItem[],
): SecurityReport {
  const uniqueRemediations = Array.from(
    new Set(findings.map((f) => f.remediation).filter(Boolean)),
  ).slice(0, 5);
  const headline =
    status === 'blocked'
      ? `Blocked by security policy: ${policy.reasons[0] ?? 'Unauthorized or destructive scan rejected.'}`
      : summary.totalFindings === 0
        ? 'No security findings detected across enabled scanners.'
        : `Detected ${summary.totalFindings} finding(s) (${summary.confirmedCount} confirmed, ${summary.aiPotentialCount} AI potential; risk score ${summary.riskScore}/100).`;
  return {
    scanId,
    status,
    headline,
    environment: policy.environment,
    safeMode: policy.safeMode,
    destructiveTestingBlocked: policy.destructiveTestingBlocked,
    nonDestructiveGuaranteed: true,
    summary,
    scannerResults,
    checkCoverage,
    topRecommendations:
      uniqueRemediations.length > 0
        ? uniqueRemediations
        : ['Maintain regular dependency, secret, and SAST scanning in CI.'],
    generatedAt: new Date().toISOString(),
  };
}

function normalizeConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    throw new BadRequestException('Finding confidence must be a finite number between 0 and 1');
  }
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

function toFinding(row: SecurityFindingRow): SecurityFinding {
  return {
    id: row.id,
    scanner: row.scanner as SecurityScannerName,
    category: row.category as SecurityFindingCategory,
    kind: row.kind as SecurityFindingKind,
    severity: row.severity as SecuritySeverity,
    title: row.title,
    description: row.description,
    filePath: row.file_path,
    lineStart: row.line_start,
    lineEnd: row.line_end,
    reproduction: row.reproduction,
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    remediation: row.remediation,
    confidence: Number(row.confidence ?? 0.8),
    ruleId: row.rule_id,
    cveId: row.cve_id,
    metadata: row.metadata ?? undefined,
  };
}

function toResponse(row: SecurityScanRow, findings: SecurityFinding[]): SecurityScanResponse {
  const scanners = (
    Array.isArray(row.scanners) && row.scanners.length > 0
      ? row.scanners
      : [...ALL_SECURITY_SCANNERS]
  ) as EnabledSecurityScanner[];
  const policy: SecurityExecutionPolicyDecision = row.policy
    ? { nonDestructiveGuaranteed: true, ...row.policy }
    : {
        allowed: true,
        environment: (row.environment as SecurityEnvironment) || 'staging',
        authorized: false,
        authorizedBy: null,
        destructiveTestingBlocked: false,
        nonDestructiveGuaranteed: true,
        safeMode: 'passive_static_only',
        reasons: [],
        targetHost: null,
        evaluatedAt: toIso(row.started_at) ?? new Date().toISOString(),
      };
  const sorted = sortFindingsBySeverity(findings);
  const summary = row.summary ?? summarizeFindings(sorted);
  const status = (row.status as SecurityScanStatus) || 'completed';
  const scannerResults =
    Array.isArray(row.report?.scannerResults) && row.report.scannerResults.length > 0
      ? row.report.scannerResults
      : buildScannerResults(scanners, status, sorted);
  const checkCoverage =
    Array.isArray(row.report?.checkCoverage) && row.report.checkCoverage.length > 0
      ? row.report.checkCoverage
      : buildCheckCoverage(scanners, status, sorted);
  const generatedReport = buildSecurityReport(
    row.id,
    status,
    policy,
    summary,
    sorted,
    scannerResults,
    checkCoverage,
  );
  const report: SecurityReport = row.report
    ? {
        ...generatedReport,
        ...row.report,
        scanId: row.report.scanId ?? row.id,
        status: row.report.status ?? status,
        nonDestructiveGuaranteed: true,
        scannerResults,
        checkCoverage,
      }
    : generatedReport;

  return {
    id: row.id,
    scanId: row.id,
    organizationId: row.organization_id,
    repositoryId: row.repository_id,
    triggeredBy: row.triggered_by,
    environment: (row.environment as SecurityEnvironment) || 'staging',
    targetUrl: row.target_url,
    branch: row.branch,
    commitSha: row.commit_sha,
    status,
    scanners,
    policy,
    summary,
    scannerResults,
    checkCoverage,
    report,
    findings: sorted,
    error: row.error ?? null,
    startedAt: toIso(row.started_at) ?? new Date().toISOString(),
    finishedAt: toIso(row.finished_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class SecurityService {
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
      default_branch: string | null;
    }>(
      `SELECT id, organization_id, full_name, default_branch FROM repositories WHERE id = $1 LIMIT 1`,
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

  async runSecurityScan(
    actorUserId: string,
    rawRepositoryId: string,
    rawInput: unknown = {},
  ): Promise<SecurityScanResponse> {
    const { repo, role } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    if (role === 'viewer') {
      throw new ForbiddenException('Viewers cannot run security scans');
    }

    const parsed = createSecurityScanSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid security scan payload',
        errors: details,
      });
    }

    const input = parsed.data;
    const policy = evaluateSecurityExecutionPolicy({
      environment: input.environment,
      targetUrl: input.targetUrl,
      destructiveTestingRequested: input.destructiveTestingRequested,
      authorized: input.authorized,
      authorizedBy: input.authorized ? actorUserId : null,
      allowedHosts: input.allowedHosts,
    });

    if (!policy.allowed) {
      const blockedFinding: SecurityFinding = {
        id: 'policy-blocked-1',
        scanner: 'policy-engine',
        category: 'insecure_config',
        kind: 'confirmed_failure',
        severity: 'high',
        title: 'Security scan blocked by execution safety policy',
        description: policy.reasons.join(' '),
        filePath: input.targetUrl ?? '',
        lineStart: null,
        lineEnd: null,
        reproduction: 'Attempted scan failed policy authorization or production safety rules.',
        evidence: policy.reasons,
        remediation:
          'Obtain explicit authorization for non-production targets and never run destructive tests against production.',
        confidence: 1,
        ruleId: 'POLICY-SAFE-EXEC',
        cveId: null,
      };
      const summary = summarizeFindings([blockedFinding]);
      const scannerResults = buildScannerResults(input.scanners, 'blocked', []);
      const checkCoverage = buildCheckCoverage(input.scanners, 'blocked', []);
      const insertBlocked = await this.database.query<SecurityScanRow>(
        `INSERT INTO security_scans (
          organization_id, repository_id, triggered_by, environment, target_url,
          branch, commit_sha, status, scanners, policy, summary, report, error,
          started_at, finished_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,'blocked',$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12,NOW(),NOW())
        RETURNING *`,
        [
          repo.organization_id,
          repo.id,
          actorUserId,
          input.environment,
          input.targetUrl ?? null,
          input.branch || repo.default_branch || 'main',
          input.commitSha ?? null,
          JSON.stringify(input.scanners),
          JSON.stringify(policy),
          JSON.stringify(summary),
          JSON.stringify(
            buildSecurityReport(
              'pending',
              'blocked',
              policy,
              summary,
              [blockedFinding],
              scannerResults,
              checkCoverage,
            ),
          ),
          policy.reasons.join(' '),
        ],
      );
      const scanRow = insertBlocked.rows[0];
      if (!scanRow) {
        throw new NotFoundException('Unable to persist blocked security scan');
      }
      const findingRow = await this.persistFindings(
        scanRow.id,
        repo.organization_id,
        repo.id,
        [blockedFinding],
      );
      const finalizedReport = buildSecurityReport(
        scanRow.id,
        'blocked',
        policy,
        summary,
        findingRow,
        scannerResults,
        checkCoverage,
      );
      await this.database.query(
        `UPDATE security_scans SET report = $1::jsonb WHERE id = $2`,
        [JSON.stringify(finalizedReport), scanRow.id],
      );
      return toResponse({ ...scanRow, report: finalizedReport }, findingRow);
    }

    const collected: SecurityFinding[] = [];
    for (const scannerName of input.scanners) {
      const adapter = getSecurityAdapter(scannerName);
      collected.push(
        ...adapter.scan({
          sourceFiles: input.sourceFiles,
          dependencies: input.dependencies,
          containers: input.containers,
        }),
      );
    }
    const sorted = sortFindingsBySeverity(collected);
    const summary = summarizeFindings(sorted);
    const scannerResults = buildScannerResults(input.scanners, 'completed', sorted);
    const checkCoverage = buildCheckCoverage(input.scanners, 'completed', sorted);

    const insertRes = await this.database.query<SecurityScanRow>(
      `INSERT INTO security_scans (
        organization_id, repository_id, triggered_by, environment, target_url,
        branch, commit_sha, status, scanners, policy, summary, report,
        started_at, finished_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,NOW(),NOW())
      RETURNING *`,
      [
        repo.organization_id,
        repo.id,
        actorUserId,
        input.environment,
        input.targetUrl ?? null,
        input.branch || repo.default_branch || 'main',
        input.commitSha ?? null,
        JSON.stringify(input.scanners),
        JSON.stringify(policy),
        JSON.stringify(summary),
        JSON.stringify(
          buildSecurityReport(
            'pending',
            'completed',
            policy,
            summary,
            sorted,
            scannerResults,
            checkCoverage,
          ),
        ),
      ],
    );
    const scanRow = insertRes.rows[0];
    if (!scanRow) {
      throw new NotFoundException('Unable to persist security scan');
    }

    const persistedFindings = await this.persistFindings(
      scanRow.id,
      repo.organization_id,
      repo.id,
      sorted,
    );
    const finalizedReport = buildSecurityReport(
      scanRow.id,
      'completed',
      policy,
      summary,
      persistedFindings,
      scannerResults,
      checkCoverage,
    );
    await this.database.query(
      `UPDATE security_scans SET report = $1::jsonb WHERE id = $2`,
      [JSON.stringify(finalizedReport), scanRow.id],
    );

    return toResponse({ ...scanRow, report: finalizedReport }, persistedFindings);
  }

  private async persistFindings(
    scanId: string,
    organizationId: string,
    repositoryId: string,
    findings: SecurityFinding[],
  ): Promise<SecurityFinding[]> {
    const out: SecurityFinding[] = [];
    for (const f of findings) {
      const res = await this.database.query<SecurityFindingRow>(
        `INSERT INTO security_findings (
          scan_id, organization_id, repository_id, scanner, category, kind,
          severity, title, description, file_path, line_start, line_end,
          reproduction, evidence, remediation, confidence, rule_id, cve_id, metadata
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19::jsonb)
        RETURNING *`,
        [
          scanId,
          organizationId,
          repositoryId,
          f.scanner,
          f.category,
          f.kind,
          f.severity,
          f.title,
          f.description,
          f.filePath,
          f.lineStart,
          f.lineEnd,
          f.reproduction,
          JSON.stringify(f.evidence),
          f.remediation,
          normalizeConfidence(f.confidence),
          f.ruleId,
          f.cveId,
          JSON.stringify(f.metadata ?? {}),
        ],
      );
      if (res.rows[0]) {
        out.push(toFinding(res.rows[0]));
      }
    }
    return out;
  }

  async listSecurityScans(
    actorUserId: string,
    rawRepositoryId: string,
  ): Promise<SecurityScanListResponse> {
    const { repo } = await this.getAccessibleRepo(actorUserId, rawRepositoryId);
    const scansRes = await this.database.query<SecurityScanRow>(
      `SELECT * FROM security_scans
       WHERE repository_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [repo.id, repo.organization_id],
    );
    if (scansRes.rows.length === 0) {
      return { repositoryId: repo.id, scans: [] };
    }
    const scanIds = scansRes.rows.map((row) => row.id);
    const findingsRes = await this.database.query<SecurityFindingRow>(
      `SELECT * FROM security_findings WHERE scan_id = ANY($1::uuid[]) ORDER BY created_at ASC`,
      [scanIds],
    );
    const findingsByScan = new Map<string, SecurityFinding[]>();
    for (const row of findingsRes.rows) {
      const bucket = findingsByScan.get(row.scan_id) ?? [];
      bucket.push(toFinding(row));
      findingsByScan.set(row.scan_id, bucket);
    }
    const scans = scansRes.rows.map((row) =>
      toResponse(row, findingsByScan.get(row.id) ?? []),
    );
    return { repositoryId: repo.id, scans };
  }

  async getSecurityScan(
    actorUserId: string,
    rawScanId: string,
  ): Promise<SecurityScanResponse> {
    const scanId = assertValidOrganizationId(rawScanId);
    const res = await this.database.query<SecurityScanRow>(
      `SELECT * FROM security_scans WHERE id = $1 LIMIT 1`,
      [scanId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Security scan not found');
    }
    await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      row.organization_id,
    );
    const findingsRes = await this.database.query<SecurityFindingRow>(
      `SELECT * FROM security_findings WHERE scan_id = $1 ORDER BY created_at ASC`,
      [row.id],
    );
    return toResponse(row, findingsRes.rows.map(toFinding));
  }

  async getSecurityReport(
    actorUserId: string,
    rawScanId: string,
  ): Promise<SecurityReport> {
    const scan = await this.getSecurityScan(actorUserId, rawScanId);
    return scan.report;
  }

  async getSecurityFindings(
    actorUserId: string,
    rawScanId: string,
    rawQuery: unknown = {},
  ): Promise<SecurityFindingsResponse> {
    const normalizedQuery =
      rawQuery && typeof rawQuery === 'object'
        ? Object.fromEntries(
            Object.entries(rawQuery as Record<string, unknown>).filter(
              ([, v]) => v !== '' && v !== undefined && v !== null,
            ),
          )
        : {};
    const parsed = securityFindingsFilterSchema.safeParse(normalizedQuery);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => i.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid findings filter parameter',
        errors: details,
      });
    }
    const filters = parsed.data;
    const scan = await this.getSecurityScan(actorUserId, rawScanId);
    const filtered = scan.findings.filter((f) => {
      if (filters.severity && f.severity !== filters.severity) return false;
      if (filters.category && f.category !== filters.category) return false;
      if (filters.scanner && f.scanner !== filters.scanner) return false;
      if (filters.kind && f.kind !== filters.kind) return false;
      return true;
    });
    return {
      scanId: scan.id,
      totalFindings: scan.findings.length,
      filteredCount: filtered.length,
      filters,
      findings: filtered,
    };
  }
}
