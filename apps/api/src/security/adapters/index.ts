import {
  scanLinesWithRules,
  SECRET_RULES,
  SEMGREP_RULES,
  type SecurityFinding,
  type SecurityFindingCategory,
  type SecurityScanInputs,
  type SecurityScannerName,
} from '../findings';

export interface SecurityScannerAdapter {
  readonly name: Exclude<SecurityScannerName, 'policy-engine'>;
  readonly command: string[];
  readonly description: string;
  readonly categoriesCovered: readonly SecurityFindingCategory[];
  scan(inputs: SecurityScanInputs): SecurityFinding[];
}

export interface SecurityScannerDescriptor {
  name: EnabledSecurityScanner;
  command: string[];
  description: string;
  categoriesCovered: SecurityFindingCategory[];
}

const KNOWN_OSV_VULNS: Array<{
  pkg: string;
  affectedPrefix: string[];
  cveId: string;
  severity: SecurityFinding['severity'];
  title: string;
  remediation: string;
}> = [
  {
    pkg: 'lodash',
    affectedPrefix: ['4.17.0', '4.17.1', '4.17.10', '4.17.11', '4.17.15', '4.17.19', '4.17.20'],
    cveId: 'CVE-2021-23337',
    severity: 'high',
    title: 'Prototype pollution / command injection in lodash',
    remediation: 'Upgrade lodash to >= 4.17.21.',
  },
  {
    pkg: 'axios',
    affectedPrefix: ['0.21.0', '0.21.1', '1.5.0'],
    cveId: 'CVE-2023-45857',
    severity: 'high',
    title: 'CSRF token exposure in axios',
    remediation: 'Upgrade axios to >= 1.6.0.',
  },
  {
    pkg: 'minimist',
    affectedPrefix: ['1.2.0', '1.2.5'],
    cveId: 'CVE-2021-44906',
    severity: 'critical',
    title: 'Prototype pollution vulnerability in minimist',
    remediation: 'Upgrade minimist to >= 1.2.6.',
  },
  {
    pkg: 'jsonwebtoken',
    affectedPrefix: ['8.5.0', '8.5.1'],
    cveId: 'CVE-2022-23529',
    severity: 'high',
    title: 'Improper secret key validation in jsonwebtoken',
    remediation: 'Upgrade jsonwebtoken to >= 9.0.0.',
  },
  {
    pkg: 'express',
    affectedPrefix: ['4.17.0', '4.17.1', '4.18.2'],
    cveId: 'CVE-2024-29041',
    severity: 'medium',
    title: 'Open redirect vulnerability in express',
    remediation: 'Upgrade express to >= 4.19.2.',
  },
  {
    pkg: 'tar',
    affectedPrefix: ['6.1.0', '6.1.11'],
    cveId: 'CVE-2021-37713',
    severity: 'high',
    title: 'Arbitrary file creation/overwrite in tar',
    remediation: 'Upgrade tar to >= 6.1.13.',
  },
  {
    pkg: 'semver',
    affectedPrefix: ['7.3.5', '7.3.7'],
    cveId: 'CVE-2022-25883',
    severity: 'high',
    title: 'Regular expression denial of service in semver',
    remediation: 'Upgrade semver to >= 7.5.2.',
  },
];

export class SemgrepAdapter implements SecurityScannerAdapter {
  readonly name = 'semgrep' as const;
  readonly command = ['semgrep', '--config', 'auto', '--json', '.'];
  readonly description =
    'Static application security testing for SQLi, XSS, auth/authz flaws, insecure configs, and dangerous code patterns.';
  readonly categoriesCovered: readonly SecurityFindingCategory[] = [
    'sql_injection',
    'xss',
    'auth',
    'insecure_config',
    'other',
  ];

  scan(inputs: SecurityScanInputs): SecurityFinding[] {
    return scanLinesWithRules(
      inputs.sourceFiles ?? [],
      'semgrep',
      SEMGREP_RULES,
      'semgrep',
    );
  }
}

export class GitleaksAdapter implements SecurityScannerAdapter {
  readonly name = 'gitleaks' as const;
  readonly command = ['gitleaks', 'detect', '--source', '.', '--report-format', 'json', '--no-git'];
  readonly description =
    'Secret scanning for hardcoded API keys, tokens, private keys, and credentials with automatic evidence redaction.';
  readonly categoriesCovered: readonly SecurityFindingCategory[] = ['secret'];

  scan(inputs: SecurityScanInputs): SecurityFinding[] {
    return scanLinesWithRules(
      inputs.sourceFiles ?? [],
      'gitleaks',
      SECRET_RULES,
      'gitleaks',
    );
  }
}

export class OsvScannerAdapter implements SecurityScannerAdapter {
  readonly name = 'osv-scanner' as const;
  readonly command = ['osv-scanner', '--format', 'json', '-r', '.'];
  readonly description =
    'Dependency vulnerability scanning against known OSV/CVE advisories across package manifests.';
  readonly categoriesCovered: readonly SecurityFindingCategory[] = ['dependency_vulnerability'];

  scan(inputs: SecurityScanInputs): SecurityFinding[] {
    const findings: SecurityFinding[] = [];
    let seq = 1;
    for (const dep of inputs.dependencies ?? []) {
      const normalizedPkg = dep.name.trim().toLowerCase();
      const version = dep.version.replace(/^[\^~>=<\s]+/, '');
      for (const advisory of KNOWN_OSV_VULNS) {
        if (
          normalizedPkg === advisory.pkg &&
          advisory.affectedPrefix.some((p) => version === p || version.startsWith(`${p}-`))
        ) {
          findings.push({
            id: `osv-${seq++}`,
            scanner: 'osv-scanner',
            category: 'dependency_vulnerability',
            kind: 'confirmed_failure',
            severity: advisory.severity,
            title: advisory.title,
            description: `Dependency ${dep.name}@${dep.version} matches known advisory ${advisory.cveId}.`,
            filePath: dep.filePath || 'package.json',
            lineStart: null,
            lineEnd: null,
            reproduction: `Run osv-scanner against ${dep.filePath || 'package.json'} with ${dep.name}@${dep.version}.`,
            evidence: [`${dep.name}@${dep.version} (${advisory.cveId})`],
            remediation: advisory.remediation,
            confidence: 0.94,
            ruleId: advisory.cveId,
            cveId: advisory.cveId,
          });
        }
      }
    }
    return findings;
  }
}

export class TrivyAdapter implements SecurityScannerAdapter {
  readonly name = 'trivy' as const;
  readonly command = ['trivy', 'fs', '--format', 'json', '--severity', 'MEDIUM,HIGH,CRITICAL', '.'];
  readonly description =
    'Container and IaC misconfiguration scanning for Dockerfiles, Compose files, and unpinned image tags.';
  readonly categoriesCovered: readonly SecurityFindingCategory[] = [
    'insecure_config',
    'container_vulnerability',
  ];

  scan(inputs: SecurityScanInputs): SecurityFinding[] {
    const findings: SecurityFinding[] = [];
    let seq = 1;
    for (const file of inputs.sourceFiles ?? []) {
      const lines = file.content.split(/\r?\n/);
      if (/dockerfile/i.test(file.path)) {
        const hasUser = lines.some((l) => /^\s*USER\s+(?!root\b)\S+/i.test(l));
        if (!hasUser) {
          findings.push({
            id: `trivy-${seq++}`,
            scanner: 'trivy',
            category: 'insecure_config',
            kind: 'confirmed_failure',
            severity: 'high',
            title: 'Container runs as root user',
            description: `${file.path} does not specify a non-root USER instruction.`,
            filePath: file.path,
            lineStart: 1,
            lineEnd: lines.length,
            reproduction: `Run trivy config ${file.path} to observe DS002 root-user finding.`,
            evidence: ['Missing non-root USER directive in Dockerfile'],
            remediation: 'Add a dedicated non-root user and switch to it with USER appuser.',
            confidence: 0.91,
            ruleId: 'AVD-DS-0002',
            cveId: null,
          });
        }
        lines.forEach((line, idx) => {
          if (/^\s*FROM\s+\S+:latest\b/i.test(line)) {
            findings.push({
              id: `trivy-${seq++}`,
              scanner: 'trivy',
              category: 'container_vulnerability',
              kind: 'ai_potential',
              severity: 'medium',
              title: 'Unpinned container base image tag (:latest)',
              description:
                'Using the mutable :latest tag can introduce unverified vulnerabilities across builds.',
              filePath: file.path,
              lineStart: idx + 1,
              lineEnd: idx + 1,
              reproduction: `Inspect ${file.path}:${idx + 1}.`,
              evidence: [line.trim()],
              remediation: 'Pin base images to an explicit version tag or SHA256 digest.',
              confidence: 0.85,
              ruleId: 'AVD-DS-0001',
              cveId: null,
            });
          }
          if (/^\s*EXPOSE\s+22\b/i.test(line)) {
            findings.push({
              id: `trivy-${seq++}`,
              scanner: 'trivy',
              category: 'insecure_config',
              kind: 'confirmed_failure',
              severity: 'medium',
              title: 'SSH port 22 exposed in container image',
              description: 'Exposing SSH inside containers expands attack surface and complicates auditing.',
              filePath: file.path,
              lineStart: idx + 1,
              lineEnd: idx + 1,
              reproduction: `Inspect ${file.path}:${idx + 1}.`,
              evidence: [line.trim()],
              remediation: 'Remove EXPOSE 22 and use platform exec/debugging channels instead.',
              confidence: 0.9,
              ruleId: 'AVD-DS-0010',
              cveId: null,
            });
          }
          if (/\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash)\b/i.test(line)) {
            findings.push({
              id: `trivy-${seq++}`,
              scanner: 'trivy',
              category: 'insecure_config',
              kind: 'ai_potential',
              severity: 'high',
              title: 'Unverified remote script piped to shell in Dockerfile',
              description: 'Piping remote downloads directly into a shell risks supply-chain tampering.',
              filePath: file.path,
              lineStart: idx + 1,
              lineEnd: idx + 1,
              reproduction: `Inspect ${file.path}:${idx + 1}.`,
              evidence: [line.trim().slice(0, 200)],
              remediation: 'Download artifacts, verify checksums/signatures, then execute.',
              confidence: 0.86,
              ruleId: 'AVD-DS-0013',
              cveId: null,
            });
          }
        });
      }
      if (/docker-compose.*\.ya?ml$|compose\.ya?ml$/i.test(file.path)) {
        lines.forEach((line, idx) => {
          if (/^\s*privileged\s*:\s*true\b/i.test(line)) {
            findings.push({
              id: `trivy-${seq++}`,
              scanner: 'trivy',
              category: 'insecure_config',
              kind: 'confirmed_failure',
              severity: 'critical',
              title: 'Privileged container enabled in Docker Compose',
              description: 'Running a container with privileged: true grants near-host root capabilities.',
              filePath: file.path,
              lineStart: idx + 1,
              lineEnd: idx + 1,
              reproduction: `Inspect ${file.path}:${idx + 1}.`,
              evidence: [line.trim()],
              remediation: 'Remove privileged: true and grant only minimal Linux capabilities.',
              confidence: 0.95,
              ruleId: 'AVD-KSV-0017',
              cveId: null,
            });
          }
          if (/^\s*image\s*:\s*['"]?\S+:latest['"]?\s*$/i.test(line)) {
            findings.push({
              id: `trivy-${seq++}`,
              scanner: 'trivy',
              category: 'container_vulnerability',
              kind: 'ai_potential',
              severity: 'medium',
              title: 'Unpinned :latest image tag in Docker Compose',
              description: 'Mutable :latest tags lead to non-reproducible and potentially vulnerable deployments.',
              filePath: file.path,
              lineStart: idx + 1,
              lineEnd: idx + 1,
              reproduction: `Inspect ${file.path}:${idx + 1}.`,
              evidence: [line.trim()],
              remediation: 'Pin Compose service images to a specific version or digest.',
              confidence: 0.84,
              ruleId: 'TRIVY-UNPINNED-TAG',
              cveId: null,
            });
          }
        });
      }
    }
    for (const container of inputs.containers ?? []) {
      if (/:latest$/i.test(container.image) || !container.image.includes(':')) {
        findings.push({
          id: `trivy-${seq++}`,
          scanner: 'trivy',
          category: 'container_vulnerability',
          kind: 'ai_potential',
          severity: 'medium',
          title: `Unpinned image tag for ${container.image}`,
          description: 'Container image lacks an immutable version tag or digest.',
          filePath: container.filePath || 'docker-compose.yml',
          lineStart: null,
          lineEnd: null,
          reproduction: `Run trivy image ${container.image}.`,
          evidence: [container.image],
          remediation: 'Pin image to a specific release version or digest.',
          confidence: 0.8,
          ruleId: 'TRIVY-UNPINNED-TAG',
          cveId: null,
        });
      }
    }
    return findings;
  }
}

export const ALL_SECURITY_SCANNERS = [
  'semgrep',
  'gitleaks',
  'osv-scanner',
  'trivy',
] as const;

export type EnabledSecurityScanner = (typeof ALL_SECURITY_SCANNERS)[number];

const ADAPTER_REGISTRY: Record<EnabledSecurityScanner, SecurityScannerAdapter> = {
  semgrep: new SemgrepAdapter(),
  gitleaks: new GitleaksAdapter(),
  'osv-scanner': new OsvScannerAdapter(),
  trivy: new TrivyAdapter(),
};

export function getSecurityAdapter(name: EnabledSecurityScanner): SecurityScannerAdapter {
  return ADAPTER_REGISTRY[name];
}

export function listSecurityScannerDescriptors(): SecurityScannerDescriptor[] {
  return ALL_SECURITY_SCANNERS.map((name) => {
    const adapter = ADAPTER_REGISTRY[name];
    return {
      name,
      command: [...adapter.command],
      description: adapter.description,
      categoriesCovered: [...adapter.categoriesCovered],
    };
  });
}
