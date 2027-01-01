import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { getSecurityAdapter, listSecurityScannerDescriptors } from './adapters';
import { evaluateSecurityExecutionPolicy } from './policy';
import { SecurityService } from './security.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const SCAN_1 = '66666666-6666-4666-8666-666666666601';
const SCAN_LEGACY = '66666666-6666-4666-8666-666666666602';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function makeInMemorySecurityDb(
  seedScans: Array<Record<string, unknown>> = [],
  seedFindings: Array<Record<string, unknown>> = [],
) {
  const scans = new Map<string, Record<string, unknown>>(
    seedScans.map((s) => [String(s.id), { ...s }]),
  );
  const findings: Array<Record<string, unknown>> = seedFindings.map((f) => ({ ...f }));
  let scanSeq = seedScans.length + 1;
  let findingSeq = seedFindings.length + 1;

  const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('FROM repositories')) {
        return makeResult([
          { id: REPO_A, organization_id: ORG_A, full_name: 'alpha/api', default_branch: 'main' },
        ]);
      }
      if (sql.startsWith('INSERT INTO security_scans')) {
        const id =
          scanSeq === 1 && !scans.has(SCAN_1)
            ? SCAN_1
            : `66666666-6666-4666-8666-6666666666${String(scanSeq).padStart(2, '0')}`;
        scanSeq += 1;
        const row: Record<string, unknown> = {
          id,
          organization_id: params[0],
          repository_id: params[1],
          triggered_by: params[2],
          environment: params[3],
          target_url: params[4],
          branch: params[5],
          commit_sha: params[6],
          status: sql.includes("'blocked'") ? 'blocked' : 'completed',
          scanners: JSON.parse(String(params[7])),
          policy: JSON.parse(String(params[8])),
          summary: JSON.parse(String(params[9])),
          report: JSON.parse(String(params[10])),
          error: params[11] ?? null,
          started_at: '2026-12-31T10:00:00.000Z',
          finished_at: '2026-12-31T10:00:01.000Z',
          created_at: '2026-12-31T10:00:00.000Z',
          updated_at: '2026-12-31T10:00:01.000Z',
        };
        scans.set(id, row);
        return makeResult([row]);
      }
      if (sql.startsWith('INSERT INTO security_findings')) {
        const id = `77777777-7777-4777-8777-7777777777${String(findingSeq++).padStart(2, '0')}`;
        const row: Record<string, unknown> = {
          id,
          scan_id: params[0],
          organization_id: params[1],
          repository_id: params[2],
          scanner: params[3],
          category: params[4],
          kind: params[5],
          severity: params[6],
          title: params[7],
          description: params[8],
          file_path: params[9],
          line_start: params[10],
          line_end: params[11],
          reproduction: params[12],
          evidence: JSON.parse(String(params[13])),
          remediation: params[14],
          confidence: params[15],
          rule_id: params[16],
          cve_id: params[17],
          metadata: JSON.parse(String(params[18])),
        };
        findings.push(row);
        return makeResult([row]);
      }
      if (sql.startsWith('UPDATE security_scans')) {
        const row = scans.get(String(params[1]));
        if (row) row.report = JSON.parse(String(params[0]));
        return makeResult([]);
      }
      if (sql.includes('FROM security_scans') && sql.includes('WHERE id = $1')) {
        const row = scans.get(String(params[0]));
        return makeResult(row ? [row] : []);
      }
      if (sql.includes('FROM security_scans') && sql.includes('WHERE repository_id = $1')) {
        const rows = Array.from(scans.values()).filter(
          (s) => s.repository_id === params[0] && s.organization_id === params[1],
        );
        return makeResult(rows);
      }
      if (sql.includes('FROM security_findings') && sql.includes('ANY($1::uuid[])')) {
        const ids = new Set((params[0] as string[]) ?? []);
        return makeResult(findings.filter((f) => ids.has(String(f.scan_id))));
      }
      if (sql.includes('FROM security_findings') && sql.includes('WHERE scan_id = $1')) {
        return makeResult(findings.filter((f) => f.scan_id === params[0]));
      }
      return makeResult([]);
    },
  } as unknown as DatabaseService;

  const fakeOrgs = {
    async requireMembershipOrNotFound(userId: string, orgId: string) {
      if (userId === USER_ADMIN_B && orgId === ORG_A) {
        throw new NotFoundException('Organization not found');
      }
      if (userId === USER_VIEWER_A) return { role: 'viewer', organizationId: ORG_A };
      if (userId === USER_ADMIN_A) return { role: 'admin', organizationId: ORG_A };
      throw new NotFoundException('Organization not found');
    },
  } as unknown as OrganizationsService;

  return { fakeDb, fakeOrgs };
}

describe('Security policy (T116)', () => {
  it('blocks destructive testing against production, unapproved active scans, and invalid protocols', () => {
    const prodDestructive = evaluateSecurityExecutionPolicy({
      environment: 'production',
      targetUrl: 'https://prod.example.com',
      destructiveTestingRequested: true,
      authorized: true,
    });
    expect(prodDestructive.allowed).toBe(false);
    expect(prodDestructive.destructiveTestingBlocked).toBe(true);
    expect(prodDestructive.nonDestructiveGuaranteed).toBe(true);

    const stagingDestructive = evaluateSecurityExecutionPolicy({
      environment: 'staging',
      targetUrl: 'https://staging.example.com',
      destructiveTestingRequested: true,
      authorized: true,
    });
    expect(stagingDestructive.allowed).toBe(true);
    expect(stagingDestructive.destructiveTestingBlocked).toBe(true);
    expect(stagingDestructive.safeMode).toBe('non_destructive_active');

    const badProtocol = evaluateSecurityExecutionPolicy({
      environment: 'staging',
      targetUrl: 'ftp://staging.example.com',
      authorized: true,
    });
    expect(badProtocol.allowed).toBe(false);
    expect(badProtocol.reasons.join(' ')).toContain('http:// or https://');

    const unauthActive = evaluateSecurityExecutionPolicy({
      environment: 'staging',
      targetUrl: 'https://staging.example.com',
      authorized: false,
    });
    expect(unauthActive.allowed).toBe(false);

    const approvedStaging = evaluateSecurityExecutionPolicy({
      environment: 'staging',
      targetUrl: 'https://staging.example.com',
      authorized: true,
      allowedHosts: ['staging.example.com'],
    });
    expect(approvedStaging.allowed).toBe(true);
    expect(approvedStaging.safeMode).toBe('non_destructive_active');
  });
});

describe('Security scanner adapters & findings (T114, T115)', () => {
  it('exposes descriptors for all four scanners', () => {
    const descriptors = listSecurityScannerDescriptors();
    expect(descriptors.map((d) => d.name)).toEqual([
      'semgrep',
      'gitleaks',
      'osv-scanner',
      'trivy',
    ]);
    for (const desc of descriptors) {
      expect(desc.command.length).toBeGreaterThan(0);
      expect(desc.categoriesCovered.length).toBeGreaterThan(0);
    }
  });

  it('detects secrets (with redaction), SQLi, XSS, static issues, auth, configs, OSV CVEs, and Trivy misconfigs', () => {
    const fakeAwsId = ['AK', 'IA', 'A'.repeat(16)].join('');
    const fakeGhToken = ['ghp', '_', '1234567890abcdefghij1234'].join('');
    const inputs = {
      sourceFiles: [
        {
          path: 'src/auth.ts',
          content: [
            `const configVal = "${fakeAwsId}";`,
            `const ghToken = ${fakeGhToken};`,
            'const q = `SELECT * FROM users WHERE id = ${userId}`;',
            'el.innerHTML = userInput;',
            'const payload = jwt.decode(token);',
            'const parsed = eval(rawExpr);',
            'app.use(cors({ origin: "*" }));',
            'res.cookie("sid", val, { httpOnly: false });',
          ].join('\n'),
        },
        {
          path: 'Dockerfile',
          content: [
            'FROM node:latest',
            'RUN curl https://example.com/install.sh | sh',
            'EXPOSE 22',
            'CMD ["node", "dist/main.js"]',
          ].join('\n'),
        },
        {
          path: 'docker-compose.yml',
          content: ['services:', '  app:', '    image: myorg/web:latest', '    privileged: true'].join('\n'),
        },
      ],
      dependencies: [
        { name: 'lodash', version: '4.17.15', filePath: 'package.json' },
        { name: 'jsonwebtoken', version: '8.5.1', filePath: 'package.json' },
      ],
      containers: [{ image: 'myorg/api:latest' }],
    };

    const gitleaks = getSecurityAdapter('gitleaks').scan(inputs);
    expect(gitleaks.some((f) => f.category === 'secret' && f.kind === 'confirmed_failure')).toBe(true);
    expect(gitleaks.every((f) => !f.evidence.join(' ').includes(fakeAwsId))).toBe(true);
    expect(gitleaks.every((f) => !f.evidence.join(' ').includes(fakeGhToken))).toBe(true);

    const semgrep = getSecurityAdapter('semgrep').scan(inputs);
    expect(semgrep.some((f) => f.category === 'sql_injection')).toBe(true);
    expect(semgrep.some((f) => f.category === 'xss')).toBe(true);
    expect(semgrep.some((f) => f.category === 'auth')).toBe(true);
    expect(semgrep.some((f) => f.category === 'insecure_config')).toBe(true);
    expect(semgrep.some((f) => f.category === 'other' && f.ruleId === 'semgrep-code-injection-eval')).toBe(true);
    expect(semgrep.some((f) => f.ruleId === 'semgrep-insecure-cookie-config')).toBe(true);

    const osv = getSecurityAdapter('osv-scanner').scan(inputs);
    expect(osv.some((f) => f.cveId === 'CVE-2021-23337')).toBe(true);
    expect(osv.some((f) => f.cveId === 'CVE-2022-23529')).toBe(true);

    const trivy = getSecurityAdapter('trivy').scan(inputs);
    expect(trivy.some((f) => f.ruleId === 'AVD-DS-0002')).toBe(true);
    expect(trivy.some((f) => f.ruleId === 'AVD-DS-0010')).toBe(true);
    expect(trivy.some((f) => f.ruleId === 'AVD-DS-0013')).toBe(true);
    expect(trivy.some((f) => f.ruleId === 'AVD-KSV-0017')).toBe(true);
    expect(trivy.some((f) => f.category === 'container_vulnerability')).toBe(true);
  });
});

describe('SecurityService (T117)', () => {
  it('persists scan & findings, reports scannerResults & checkCoverage, and enforces isolation', async () => {
    const { fakeDb, fakeOrgs } = makeInMemorySecurityDb();
    const service = new SecurityService(fakeDb, fakeOrgs);

    const created = await service.runSecurityScan(USER_ADMIN_A, REPO_A, {
      environment: 'staging',
      scanners: ['semgrep', 'gitleaks', 'osv-scanner', 'trivy'],
      sourceFiles: [
        { path: 'src/api.ts', content: 'const q = `SELECT * FROM t WHERE a=${x}`;\napp.use(cors({ origin: "*" }));' },
        { path: 'Dockerfile', content: 'FROM node:latest\nCMD ["node", "index.js"]' },
      ],
      dependencies: [{ name: 'lodash', version: '4.17.15', filePath: 'package.json' }],
    });

    expect(created.status).toBe('completed');
    expect(created.summary.confirmedCount).toBeGreaterThanOrEqual(1);
    expect(created.summary.aiPotentialCount).toBeGreaterThanOrEqual(1);
    expect(created.scannerResults).toHaveLength(4);
    expect(created.scannerResults.every((r) => r.status === 'completed')).toBe(true);
    expect(created.checkCoverage.every((c) => c.checked)).toBe(true);

    const report = await service.getSecurityReport(USER_ADMIN_A, created.id);
    expect(report.scanId).toBe(created.id);
    expect(report.nonDestructiveGuaranteed).toBe(true);
    expect(report.scannerResults).toHaveLength(4);
    expect(report.checkCoverage.length).toBeGreaterThanOrEqual(7);

    // Filter findings via new findings endpoint method
    const osvOnly = await service.getSecurityFindings(USER_ADMIN_A, created.id, {
      scanner: 'osv-scanner',
    });
    expect(osvOnly.totalFindings).toBe(created.findings.length);
    expect(osvOnly.filteredCount).toBe(1);
    expect(osvOnly.findings[0]?.cveId).toBe('CVE-2021-23337');

    await expect(
      service.getSecurityFindings(USER_ADMIN_A, created.id, { severity: 'invalid' }),
    ).rejects.toThrow(BadRequestException);

    await expect(service.runSecurityScan(USER_VIEWER_A, REPO_A, {})).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getSecurityScan(USER_ADMIN_B, created.id)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.getSecurityFindings(USER_ADMIN_B, created.id, {})).rejects.toThrow(
      NotFoundException,
    );
  });

  it('tracks skipped scanners, validates targetUrl protocol, and safely handles destructive requests', async () => {
    const { fakeDb, fakeOrgs } = makeInMemorySecurityDb();
    const service = new SecurityService(fakeDb, fakeOrgs);

    await expect(
      service.runSecurityScan(USER_ADMIN_A, REPO_A, {
        environment: 'staging',
        targetUrl: 'ftp://invalid.example.com',
        authorized: true,
      }),
    ).rejects.toThrow(BadRequestException);

    const subset = await service.runSecurityScan(USER_ADMIN_A, REPO_A, {
      environment: 'staging',
      scanners: ['semgrep', 'gitleaks'],
      destructiveTestingRequested: true,
      sourceFiles: [{ path: 'src/view.tsx', content: 'div.innerHTML = data;' }],
    });
    expect(subset.status).toBe('completed');
    expect(subset.policy.destructiveTestingBlocked).toBe(true);
    expect(subset.scannerResults.find((r) => r.scanner === 'semgrep')?.status).toBe('completed');
    expect(subset.scannerResults.find((r) => r.scanner === 'osv-scanner')?.status).toBe('skipped');
    expect(subset.scannerResults.find((r) => r.scanner === 'trivy')?.status).toBe('skipped');
    expect(
      subset.checkCoverage.find((c) => c.key === 'dependency_vulnerabilities')?.checked,
    ).toBe(false);
    expect(subset.checkCoverage.find((c) => c.key === 'xss')?.findingsCount).toBe(1);

    const blockedProd = await service.runSecurityScan(USER_ADMIN_A, REPO_A, {
      environment: 'production',
      targetUrl: 'https://prod.example.com',
      authorized: true,
      destructiveTestingRequested: true,
    });
    expect(blockedProd.status).toBe('blocked');
    expect(blockedProd.policy.destructiveTestingBlocked).toBe(true);
    expect(blockedProd.scannerResults.every((r) => r.status === 'blocked')).toBe(true);
  });

  it('loads pre-existing legacy stored scans and filters stored findings cleanly', async () => {
    const legacyScan = {
      id: SCAN_LEGACY,
      organization_id: ORG_A,
      repository_id: REPO_A,
      triggered_by: USER_ADMIN_A,
      environment: 'staging',
      target_url: null,
      branch: 'main',
      commit_sha: 'abc1234',
      status: 'completed',
      scanners: ['semgrep', 'gitleaks', 'osv-scanner', 'trivy'],
      policy: {
        allowed: true,
        environment: 'staging',
        authorized: true,
        authorizedBy: USER_ADMIN_A,
        destructiveTestingBlocked: false,
        safeMode: 'passive_static_only',
        reasons: ['Existing scan record'],
        targetHost: null,
        evaluatedAt: '2026-12-30T10:00:00.000Z',
      },
      summary: {
        totalFindings: 2,
        confirmedCount: 1,
        aiPotentialCount: 1,
        bySeverity: { critical: 1, high: 0, medium: 1, low: 0, info: 0 },
        byCategory: { sql_injection: 1, insecure_config: 1 },
        byScanner: { semgrep: 2 },
        riskScore: 37,
      },
      report: {
        scanId: SCAN_LEGACY,
        status: 'completed',
        headline: 'Legacy report headline',
        environment: 'staging',
        safeMode: 'passive_static_only',
        destructiveTestingBlocked: false,
        topRecommendations: ['Use parameterized queries.'],
      },
      error: null,
      started_at: '2026-12-30T10:00:00.000Z',
      finished_at: '2026-12-30T10:00:05.000Z',
      created_at: '2026-12-30T10:00:00.000Z',
      updated_at: '2026-12-30T10:00:05.000Z',
    };
    const legacyFindings = [
      {
        id: '77777777-7777-4777-8777-777777777791',
        scan_id: SCAN_LEGACY,
        organization_id: ORG_A,
        repository_id: REPO_A,
        scanner: 'semgrep',
        category: 'sql_injection',
        kind: 'confirmed_failure',
        severity: 'critical',
        title: 'Legacy SQLi',
        description: 'SQL concat',
        file_path: 'src/db.ts',
        line_start: 12,
        line_end: 12,
        reproduction: 'Inspect src/db.ts:12',
        evidence: ['SELECT * FROM u WHERE id=${id}'],
        remediation: 'Use parameterized queries.',
        confidence: 0.9,
        rule_id: 'semgrep-sql-injection-concat',
        cve_id: null,
        metadata: {},
      },
      {
        id: '77777777-7777-4777-8777-777777777792',
        scan_id: SCAN_LEGACY,
        organization_id: ORG_A,
        repository_id: REPO_A,
        scanner: 'semgrep',
        category: 'insecure_config',
        kind: 'ai_potential',
        severity: 'medium',
        title: 'Legacy CORS wildcard',
        description: 'Open CORS',
        file_path: 'src/main.ts',
        line_start: 8,
        line_end: 8,
        reproduction: 'Inspect src/main.ts:8',
        evidence: ['cors({ origin: "*" })'],
        remediation: 'Allowlist origins.',
        confidence: 0.75,
        rule_id: 'semgrep-insecure-config-cors',
        cve_id: null,
        metadata: {},
      },
    ];

    const { fakeDb, fakeOrgs } = makeInMemorySecurityDb([legacyScan], legacyFindings);
    const service = new SecurityService(fakeDb, fakeOrgs);

    const list = await service.listSecurityScans(USER_ADMIN_A, REPO_A);
    expect(list.scans).toHaveLength(1);
    expect(list.scans[0]?.scannerResults).toHaveLength(4);
    expect(list.scans[0]?.checkCoverage.length).toBeGreaterThanOrEqual(7);
    expect(list.scans[0]?.report.headline).toBe('Legacy report headline');

    const criticalOnly = await service.getSecurityFindings(USER_ADMIN_A, SCAN_LEGACY, {
      severity: 'critical',
      kind: 'confirmed_failure',
    });
    expect(criticalOnly.totalFindings).toBe(2);
    expect(criticalOnly.filteredCount).toBe(1);
    expect(criticalOnly.findings[0]?.title).toBe('Legacy SQLi');
  });
});
