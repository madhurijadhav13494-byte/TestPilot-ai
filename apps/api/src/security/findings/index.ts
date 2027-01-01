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

export type SecurityCheckAreaKey =
  | 'static_issues'
  | 'secrets'
  | 'dependency_vulnerabilities'
  | 'insecure_config'
  | 'sql_injection'
  | 'xss'
  | 'auth_checks'
  | 'container_vulnerabilities';

export interface SecurityCheckAreaDefinition {
  key: SecurityCheckAreaKey;
  label: string;
  categories: SecurityFindingCategory[];
  scanners: Array<Exclude<SecurityScannerName, 'policy-engine'>>;
}

export const SECURITY_CHECK_AREAS: readonly SecurityCheckAreaDefinition[] = [
  {
    key: 'static_issues',
    label: 'Static security issues',
    categories: ['other'],
    scanners: ['semgrep'],
  },
  {
    key: 'secrets',
    label: 'Secrets & credentials',
    categories: ['secret'],
    scanners: ['gitleaks'],
  },
  {
    key: 'dependency_vulnerabilities',
    label: 'Dependency vulnerabilities',
    categories: ['dependency_vulnerability'],
    scanners: ['osv-scanner'],
  },
  {
    key: 'insecure_config',
    label: 'Insecure configurations',
    categories: ['insecure_config'],
    scanners: ['semgrep', 'trivy'],
  },
  {
    key: 'sql_injection',
    label: 'SQL injection risks',
    categories: ['sql_injection'],
    scanners: ['semgrep'],
  },
  {
    key: 'xss',
    label: 'XSS risks',
    categories: ['xss'],
    scanners: ['semgrep'],
  },
  {
    key: 'auth_checks',
    label: 'Authentication & authorization checks',
    categories: ['auth'],
    scanners: ['semgrep'],
  },
  {
    key: 'container_vulnerabilities',
    label: 'Container vulnerabilities',
    categories: ['container_vulnerability'],
    scanners: ['trivy'],
  },
];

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
    remediation:
      'Revoke and rotate the key immediately, then load credentials from a secret manager or environment variable.',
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
    remediation:
      'Remove the private key from version control, rotate the certificate/key pair, and store secrets securely.',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
  {
    ruleId: 'gitleaks-github-token',
    category: 'secret',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.97,
    title: 'Hardcoded GitHub token detected',
    description: 'A GitHub personal access or app token appears to be committed in source code.',
    remediation:
      'Revoke the token in GitHub settings, rotate credentials, and inject tokens via runtime secrets.',
    pattern: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
  },
  {
    ruleId: 'gitleaks-slack-token',
    category: 'secret',
    severity: 'high',
    kind: 'confirmed_failure',
    confidence: 0.94,
    title: 'Hardcoded Slack API token detected',
    description: 'A Slack bot, user, or app token was detected in repository source.',
    remediation: 'Revoke the Slack token and move it into encrypted secret storage.',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  },
  {
    ruleId: 'gitleaks-stripe-live-key',
    category: 'secret',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.97,
    title: 'Hardcoded Stripe live secret key detected',
    description: 'A live Stripe secret key appears to be embedded in repository files.',
    remediation: 'Roll the Stripe API key immediately and load it from environment secrets.',
    pattern: /\bsk_live_[A-Za-z0-9]{16,}\b/,
  },
  {
    ruleId: 'gitleaks-google-api-key',
    category: 'secret',
    severity: 'high',
    kind: 'confirmed_failure',
    confidence: 0.9,
    title: 'Hardcoded Google API key detected',
    description: 'A Google Cloud/Maps API key literal was detected in repository source.',
    remediation: 'Restrict and rotate the API key, then supply it from environment configuration.',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/,
  },
  {
    ruleId: 'gitleaks-generic-secret',
    category: 'secret',
    severity: 'high',
    kind: 'ai_potential',
    confidence: 0.72,
    title: 'Possible hardcoded secret or API token',
    description: 'A literal credential assignment (secret/api_key/password/token) was detected.',
    remediation:
      'Move sensitive values to environment variables or a dedicated vault and verify no real secret was committed.',
    pattern:
      /\b(?:api[_-]?key|secret|password|jwt[_-]?secret|client[_-]?secret)\s*[:=]\s*['"][^'"]{8,}['"]/i,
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
    description:
      'A SQL query string appears to concatenate or interpolate untrusted variables directly.',
    remediation:
      'Use parameterized queries or prepared statements ($1, ?, :param) instead of string concatenation.',
    pattern: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\+\s*[a-zA-Z_][\w.]*|\$\{[^}]+\})/i,
  },
  {
    ruleId: 'semgrep-xss-dangerous-html',
    category: 'xss',
    severity: 'high',
    kind: 'confirmed_failure',
    confidence: 0.88,
    title: 'Cross-site scripting (XSS) risk from raw HTML injection',
    description:
      'Direct HTML insertion (dangerouslySetInnerHTML, innerHTML, outerHTML, insertAdjacentHTML, v-html, or document.write) can execute untrusted scripts.',
    remediation:
      'Render escaped text nodes or sanitize HTML with a strict allowlist sanitizer (e.g. DOMPurify).',
    pattern:
      /dangerouslySetInnerHTML|\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|document\.write\s*\(|\bv-html\s*=/,
  },
  {
    ruleId: 'semgrep-code-injection-eval',
    category: 'other',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.91,
    title: 'Static code injection risk via eval or dynamic Function',
    description: 'Dynamic code evaluation (eval / new Function) can execute untrusted input.',
    remediation:
      'Remove eval/new Function and replace with structured parsing or explicit dispatch tables.',
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(/,
  },
  {
    ruleId: 'semgrep-command-injection-exec',
    category: 'other',
    severity: 'high',
    kind: 'ai_potential',
    confidence: 0.78,
    title: 'Potential command injection via interpolated shell exec',
    description: 'Shell command execution appears to interpolate variables into a command string.',
    remediation:
      'Use execFile/spawn with explicit argument arrays and avoid invoking a shell with dynamic strings.',
    pattern: /\b(?:exec|execSync)\s*\([^)]*(?:\$\{[^}]+\}|\+\s*[a-zA-Z_][\w.]*)/,
  },
  {
    ruleId: 'semgrep-weak-crypto',
    category: 'other',
    severity: 'medium',
    kind: 'ai_potential',
    confidence: 0.8,
    title: 'Weak cryptographic hash or cipher usage',
    description: 'MD5, SHA-1, or legacy createCipher APIs are cryptographically weak.',
    remediation: 'Use SHA-256/SHA-512, Argon2/scrypt/bcrypt for passwords, and AES-256-GCM ciphers.',
    pattern: /createHash\s*\(\s*['"](?:md5|sha1)['"]\s*\)|createCipher\s*\(/i,
  },
  {
    ruleId: 'semgrep-insecure-config-cors',
    category: 'insecure_config',
    severity: 'medium',
    kind: 'ai_potential',
    confidence: 0.75,
    title: 'Insecure CORS or TLS configuration detected',
    description:
      'Wildcard CORS origin or disabled TLS verification weakens transport and origin security.',
    remediation:
      'Restrict CORS origins to an explicit allowlist and keep TLS certificate verification enabled.',
    pattern:
      /rejectUnauthorized\s*:\s*false|Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*['"]|cors\s*\(\s*\{\s*origin\s*:\s*['"]\*['"]/i,
  },
  {
    ruleId: 'semgrep-insecure-cookie-config',
    category: 'insecure_config',
    severity: 'medium',
    kind: 'confirmed_failure',
    confidence: 0.84,
    title: 'Insecure cookie flag configuration (httpOnly/secure disabled)',
    description:
      'Disabling httpOnly or secure flags exposes session cookies to script access or plaintext transport.',
    remediation: 'Set httpOnly: true, secure: true, and sameSite: "lax" or "strict" on cookies.',
    pattern: /\b(?:httpOnly|secure)\s*:\s*false\b/,
  },
  {
    ruleId: 'semgrep-insecure-auth-jwt-none',
    category: 'auth',
    severity: 'critical',
    kind: 'confirmed_failure',
    confidence: 0.92,
    title: 'Insecure JWT verification or missing auth check',
    description:
      'JWT verification disables signature or expiration validation, or uses insecure "none" algorithm.',
    remediation:
      'Enforce strong signing algorithms (RS256/HS256), validate expiration and issuer, and reject unsigned tokens.',
    pattern:
      /algorithms\s*:\s*\[\s*['"]none['"]|jwt\.decode\s*\(|ignoreExpiration\s*:\s*true|verify\s*:\s*false/i,
  },
  {
    ruleId: 'semgrep-auth-skip-check',
    category: 'auth',
    severity: 'high',
    kind: 'ai_potential',
    confidence: 0.68,
    title: 'Potential bypassed authorization guard',
    description:
      'Code contains patterns suggesting an authentication or authorization guard may be bypassed.',
    remediation:
      'Ensure all protected routes enforce session and role checks with deny-by-default semantics.',
    pattern:
      /\b(?:skipAuth|disableAuth|bypassAuth)\s*[:=]\s*true|\b(?:allowAnonymous|permitAll)\s*\(|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/i,
  },
];

export function redactSecretLine(line: string): string {
  return line
    .replace(/(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/g, '***REDACTED_PRIVATE_KEY***')
    .replace(/\b(AKIA[0-9A-Z]{4})[0-9A-Z]{12}\b/g, '$1***REDACTED***')
    .replace(/\b(gh[pousr]_[A-Za-z0-9_]{4})[A-Za-z0-9_]+\b/g, '$1***REDACTED***')
    .replace(/\b(xox[baprs]-[A-Za-z0-9-]{4})[A-Za-z0-9-]+\b/g, '$1***REDACTED***')
    .replace(/\b(sk_live_[A-Za-z0-9]{4})[A-Za-z0-9]+\b/g, '$1***REDACTED***')
    .replace(/\b(AIza[0-9A-Za-z_-]{4})[0-9A-Za-z_-]+\b/g, '$1***REDACTED***')
    .replace(/(['"])([^'"]{4})[^'"]*(['"])/g, '$1$2***REDACTED***$3')
    .trim()
    .slice(0, 200);
}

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
          const evidenceLine =
            rule.category === 'secret' ? redactSecretLine(line) : line.trim().slice(0, 200);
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
            evidence: [evidenceLine],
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
