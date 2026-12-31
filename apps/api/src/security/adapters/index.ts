import {
  scanLinesWithRules,
  SECRET_RULES,
  SEMGREP_RULES,
  type SecurityFinding,
  type SecurityScanInputs,
  type SecurityScannerName,
} from '../findings';

export interface SecurityScannerAdapter {
  readonly name: Exclude<SecurityScannerName, 'policy-engine'>;
  readonly command: string[];
  scan(inputs: SecurityScanInputs): SecurityFinding[];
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
];

export class SemgrepAdapter implements SecurityScannerAdapter {
  readonly name = 'semgrep' as const;
  readonly command = ['semgrep', '--config', 'auto', '--json', '.'];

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

  scan(inputs: SecurityScanInputs): SecurityFinding[] {
    const findings: SecurityFinding[] = [];
    let seq = 1;
    for (const file of inputs.sourceFiles ?? []) {
      if (/dockerfile/i.test(file.path)) {
        const lines = file.content.split(/\r?\n/);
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
              description: 'Using the mutable :latest tag can introduce unverified vulnerabilities across builds.',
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
