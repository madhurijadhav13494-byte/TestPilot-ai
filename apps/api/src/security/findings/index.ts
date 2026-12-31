export type SecurityScannerName =
  | 'semgrep'
  | 'gitleaks'
  | 'osv-scanner'
  | 'trivy'
  | 'policy-engine';

export type SecurityFindingCategory =
  | 'secret'
  | 'insecure_config'
  | 'sql_injection'
  | 'xss'
  | 'auth'
  | 'dependency_vulnerability'
  | 'container_vulnerability'
  | 'other';

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type SecurityFindingKind = 'confirmed_failure' | 'ai_potential';

export interface SecurityFinding {
  id: string;
  scanner: SecurityScannerName;
  category: SecurityFindingCategory;
  kind: SecurityFindingKind;
  severity: SecuritySeverity;
  title: string;
  description: string;
  filePath: string;
  lineStart: number | null;
  lineEnd: number | null;
  reproduction: string;
  evidence: string[];
  remediation: string;
  confidence: number;
  ruleId: string | null;
  cveId: string | null;
  metadata?: Record<string, unknown>;
}

export interface SecuritySourceFile {
  path: string;
  content: string;
}

export interface SecurityDependencyInput {
  name: string;
  version: string;
  filePath?: string;
}

export interface SecurityContainerInput {
  image: string;
  filePath?: string;
}

export interface SecurityScanInputs {
  sourceFiles?: SecuritySourceFile[];
  dependencies?: SecurityDependencyInput[];
  containers?: SecurityContainerInput[];
}

interface PatternRule {
  ruleId: string;
  category: SecurityFindingCategory;
  severity: SecuritySeverity;
  kind: SecurityFindingKind;
  confidence: number;
  title: string;
  description: string;
  remediation: string;
  pattern: RegExp;
}

export const SECRET_RULES: readonly PatternRule[] = [
  {
    ruleId: 'gitleaks-aws-access-key',
    category: 'secret',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.96,
    title: 'Hardcoded AWS access key detected',
    description: 'An AWS access key ID appears to be hardcoded in source code or configuration.',
    remediation: 'Revoke and rotate the key immediately, then load credentials from a secret manager or environment variable.',
    pattern: /AKIA[0-9A-Z]{16}/,
  },
  {
    ruleId: 'gitleaks-private-key',
    category: 'secret',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.98,
    title: 'Hardcoded private key detected',
    description: 'A PEM-encoded private key block was found in repository files.',
    remediation: 'Remove the private key from version control, rotate the certificate/key pair, and store secrets securely.',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
  {
    ruleId: 'gitleaks-generic-secret',
    category: 'secret',
    severity: 'high',
    kind: 'ai_potential',
    confidence: 0.72,
    title: 'Possible hardcoded secret or API token',
    description: 'A literal credential assignment (secret/api_key/password/token) was detected.',
    remediation: 'Move sensitive values to environment variables or a dedicated vault and verify no real secret was committed.',
    pattern: /\b(?:api[_-]?key|secret|password|jwt[_-]?secret|client[_-]?secret)\s*[:=]\s*['"][^'"]{8,}['"]/i,
  },
];

export const SEMGREP_RULES: readonly PatternRule[] = [
  {
    ruleId: 'semgrep-sql-injection-concat',
    category: 'sql_injection',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.9,
    title: 'Potential SQL injection via dynamic string interpolation',
    description: 'A SQL query string appears to concatenate or interpolate untrusted variables directly.',
    remediation: 'Use parameterized queries or prepared statements ($1, ?, :param) instead of string concatenation.',
    pattern: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\+\s*[a-zA-Z_][\w.]*|\$\{[^}]+\})/i,
  },
  {
    ruleId: 'semgrep-xss-dangerous-html',
    category: 'xss',
    severity: 'high',
    kind: 'confirmed_failure',
    confidence: 0.88,
    title: 'Cross-site scripting (XSS) risk from raw HTML injection',
    description: 'Direct HTML insertion (dangerouslySetInnerHTML, innerHTML, or document.write) can execute untrusted scripts.',
    remediation: 'Render escaped text nodes or sanitize HTML with a strict allowlist sanitizer (e.g. DOMPurify).',
    pattern: /dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\s*\(/,
  },
  {
    ruleId: 'semgrep-insecure-config-cors',
    category: 'insecure_config',
    severity: 'medium',
    kind: 'ai_potential',
    confidence: 0.75,
    title: 'Insecure CORS or TLS configuration detected',
    description: 'Wildcard CORS origin or disabled TLS verification weakens transport and origin security.',
    remediation: 'Restrict CORS origins to an explicit allowlist and keep TLS certificate verification enabled.',
    pattern: /rejectUnauthorized\s*:\s*false|Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*['"]|cors\s*\(\s*\{\s*origin\s*:\s*['"]\*['"]/i,
  },
  {
    ruleId: 'semgrep-insecure-auth-jwt-none',
    category: 'auth',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.92,
    title: 'Insecure JWT verification or missing auth check',
    description: 'JWT verification disables signature validation or uses insecure "none" algorithm.',
    remediation: 'Enforce strong signing algorithms (RS256/HS256), validate expiration and issuer, and reject unsigned tokens.',
    pattern: /algorithms\s*:\s*\[\s*['"]none['"]|jwt\.decode\s*\(/i,
  },
  {
    ruleId: 'semgrep-auth-skip-check',
    category: 'auth',
    severity: 'high',
    kind: 'ai_potential',
    confidence: 0.68,
    title: 'Potential bypassed authorization guard',
    description: 'Code contains patterns suggesting an authentication or authorization guard may be bypassed.',
    remediation: 'Ensure all protected routes enforce session and role checks with deny-by-default semantics.',
    pattern: /\b(?:skipAuth|disableAuth|bypassAuth)\s*[:=]\s*true|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/i,
  },
];

export function scanLinesWithRules(
  files: SecuritySourceFile[],
  scanner: SecurityScannerName,
  rules: readonly PatternRule[],
  idPrefix: string,
): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  let seq = 1;
  for (const file of files) {
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      for (const rule of rules) {
        if (rule.pattern.test(line)) {
          const maskedLine =
            rule.category === 'secret'
              ? line.replace(/(['"])([^'"]{4})[^'"]*(['"])/g, '$1$2***REDACTED***$3')
              : line.trim().slice(0, 200);
          findings.push({
            id: `${idPrefix}-${seq++}`,
            scanner,
            category: rule.category,
            kind: rule.kind,
            severity: rule.severity,
            title: rule.title,
            description: rule.description,
            filePath: file.path,
            lineStart: i + 1,
            lineEnd: i + 1,
            reproduction: `Inspect ${file.path}:${i + 1} matching rule ${rule.ruleId}.`,
            evidence: [maskedLine],
            remediation: rule.remediation,
            confidence: rule.confidence,
            ruleId: rule.ruleId,
            cveId: null,
          });
        }
      }
    }
  }
  return findings;
}

export function sortFindingsBySeverity(findings: SecurityFinding[]): SecurityFinding[] {
  const order: Record<SecuritySeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };
  return [...findings].sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
}
