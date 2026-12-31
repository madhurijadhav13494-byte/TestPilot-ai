import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { getSecurityAdapter } from './adapters';
import { evaluateSecurityExecutionPolicy } from './policy';
import { SecurityService } from './security.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const REPO_A = '44444444-4444-4444-8444-444444444401';
const SCAN_1 = '66666666-6666-4666-8666-666666666601';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

describe('Security policy (T116)', () => {
  it('blocks destructive testing against production and unapproved active target scans', () => {
    const prodDestructive = evaluateSecurityExecutionPolicy({
      environment: 'production',
      targetUrl: 'https://prod.example.com',
      destructiveTestingRequested: true,
      authorized: true,
    });
    expect(prodDestructive.allowed).toBe(false);
    expect(prodDestructive.destructiveTestingBlocked).toBe(true);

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
  it('detects secrets, SQL injection, XSS, auth issues, OSV CVEs, and Dockerfile misconfigs', () => {
    const fakeSampleId = ['AK', 'IA', '0'.repeat(16)].join('');
    const inputs = {
      sourceFiles: [
        {
          path: 'src/auth.ts',
          content: [
            `const configVal = "${fakeSampleId}";`,
            'const q = `SELECT * FROM users WHERE id = ${userId}`;',
            'el.innerHTML = userInput;',
            'const payload = jwt.decode(token);',
            'app.use(cors({ origin: "*" }));',
          ].join('\n'),
        },
        {
          path: 'Dockerfile',
          content: 'FROM node:latest\nCMD ["node", "dist/main.js"]',
        },
      ],
      dependencies: [{ name: 'lodash', version: '4.17.15', filePath: 'package.json' }],
      containers: [{ image: 'myorg/api:latest' }],
    };

    const gitleaks = getSecurityAdapter('gitleaks').scan(inputs);
    expect(gitleaks.some((f) => f.category === 'secret' && f.kind === 'confirmed_failure')).toBe(true);

    const semgrep = getSecurityAdapter('semgrep').scan(inputs);
    expect(semgrep.some((f) => f.category === 'sql_injection')).toBe(true);
    expect(semgrep.some((f) => f.category === 'xss')).toBe(true);
    expect(semgrep.some((f) => f.category === 'auth')).toBe(true);
    expect(semgrep.some((f) => f.category === 'insecure_config')).toBe(true);

    const osv = getSecurityAdapter('osv-scanner').scan(inputs);
    expect(osv.some((f) => f.cveId === 'CVE-2021-23337')).toBe(true);

    const trivy = getSecurityAdapter('trivy').scan(inputs);
    expect(trivy.some((f) => f.ruleId === 'AVD-DS-0002')).toBe(true);
    expect(trivy.some((f) => f.category === 'container_vulnerability')).toBe(true);
  });
});

describe('SecurityService (T117)', () => {
  it('persists scan & findings, distinguishes confirmed vs ai_potential, and enforces isolation', async () => {
    const scans = new Map<string, Record<string, unknown>>();
    const findings: Array<Record<string, unknown>> = [];
    let findingCounter = 1;

    const fakeDb = {
      async query(sql: string, params: unknown[] = []) {
        if (sql.includes('FROM repositories')) {
          return makeResult([{ id: REPO_A, organization_id: ORG_A, full_name: 'alpha/api', default_branch: 'main' }]);
        }
        if (sql.startsWith('INSERT INTO security_scans')) {
          const row = {
            id: SCAN_1,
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
          scans.set(SCAN_1, row);
          return makeResult([row]);
        }
        if (sql.startsWith('INSERT INTO security_findings')) {
          const row = {
            id: `77777777-7777-4777-8777-77777777770${findingCounter++}`,
            scan_id: params[0],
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
        if (sql.includes('FROM security_findings')) {
          return makeResult(findings);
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

    const service = new SecurityService(fakeDb, fakeOrgs);
    const created = await service.runSecurityScan(USER_ADMIN_A, REPO_A, {
      environment: 'staging',
      sourceFiles: [
        { path: 'src/api.ts', content: 'const q = `SELECT * FROM t WHERE a=${x}`;\napp.use(cors({ origin: "*" }));' },
      ],
    });
    expect(created.status).toBe('completed');
    expect(created.summary.confirmedCount).toBeGreaterThanOrEqual(1);
    expect(created.summary.aiPotentialCount).toBeGreaterThanOrEqual(1);

    const report = await service.getSecurityReport(USER_ADMIN_A, created.id);
    expect(report.scanId).toBe(created.id);

    await expect(service.runSecurityScan(USER_VIEWER_A, REPO_A, {})).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getSecurityScan(USER_ADMIN_B, created.id)).rejects.toThrow(
      NotFoundException,
    );
  });
});
