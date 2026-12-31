import type { RawIssueFinding, SourceFileInput } from '../issues.types';

interface StaticRule {
  category: string;
  title: string;
  description: string;
  severity: RawIssueFinding['suggestedSeverity'];
  pattern: RegExp;
  remediation: string;
  confidence: number;
}

const STATIC_RULES: readonly StaticRule[] = [
  {
    category: 'null-undefined',
    title: 'Potential null/undefined dereference',
    description:
      'Non-null assertion or chained property access after a nullable check can throw a TypeError or AttributeError at runtime.',
    severity: 'high',
    pattern: /\b[a-zA-Z_$][\w$]*!\.[a-zA-Z_$][\w$]*|\bNone\.[a-zA-Z_]\w*|\bundefined\.[a-zA-Z_$]\w*/,
    remediation:
      'Guard against null/undefined explicitly or use optional chaining with a safe fallback before dereferencing.',
    confidence: 0.72,
  },
  {
    category: 'null-undefined',
    title: 'Unchecked JSON.parse or optional lookup result',
    description:
      'Parsing or reading dynamic input without null/shape validation may produce unexpected undefined values or runtime exceptions.',
    severity: 'medium',
    pattern: /\bJSON\.parse\s*\([^)]+\)\.[a-zA-Z_$][\w$]*/,
    remediation:
      'Parse into an unknown variable, wrap in try/catch, and validate the schema (e.g., Zod) before accessing properties.',
    confidence: 0.68,
  },
  {
    category: 'input-handling',
    title: 'Potential SQL or command string interpolation',
    description:
      'Interpolating untrusted input directly into query or shell strings risks injection and malformed input failures.',
    severity: 'critical',
    pattern:
      /(?:SELECT|INSERT|UPDATE|DELETE)\s+[^'"`]*\$\{|(?:exec|execSync|os\.system|subprocess\.call)\s*\([^)]*(?:\$\{|\+\s*\w+)/i,
    remediation:
      'Use parameterized queries or safe argument arrays instead of string interpolation or concatenation.',
    confidence: 0.85,
  },
  {
    category: 'input-handling',
    title: 'Unsafe dynamic code evaluation',
    description:
      'Use of eval() or new Function() executes arbitrary strings and creates severe input-handling and security risks.',
    severity: 'critical',
    pattern: /\b(?:eval|new\s+Function)\s*\(/,
    remediation: 'Replace dynamic evaluation with explicit lookup maps or structured parsing.',
    confidence: 0.88,
  },
  {
    category: 'input-handling',
    title: 'Missing input validation or empty catch block',
    description:
      'Silently swallowing exceptions in an empty catch/except block hides invalid input errors and makes defects hard to diagnose.',
    severity: 'medium',
    pattern: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept(?:\s+\w+)?:\s*pass\b/,
    remediation:
      'Log the error with context or rethrow a structured domain exception rather than ignoring the failure.',
    confidence: 0.76,
  },
  {
    category: 'logic-inconsistency',
    title: 'Suspicious assignment inside conditional expression',
    description:
      'A single "=" inside an if/while condition may be an accidental assignment instead of an equality comparison.',
    severity: 'high',
    pattern: /\bif\s*\(\s*[a-zA-Z_$][\w$]*\s*=\s*[^=][^)]*\)/,
    remediation:
      'Replace "=" with strict equality ("===" or "==") or extract the assignment before the conditional.',
    confidence: 0.74,
  },
  {
    category: 'logic-inconsistency',
    title: 'Constant conditional branch detected',
    description:
      'A hardcoded boolean condition makes one execution path unreachable or permanently forces a branch.',
    severity: 'low',
    pattern: /\bif\s*\(\s*(?:true|false|True|False)\s*\)/,
    remediation:
      'Remove dead branches or replace the constant literal with the intended runtime predicate.',
    confidence: 0.65,
  },
  {
    category: 'logic-inconsistency',
    title: 'Redundant self-comparison detected',
    description:
      'Comparing a variable to itself is usually a copy-paste bug that always evaluates to the same result (except NaN).',
    severity: 'medium',
    pattern: /\b([a-zA-Z_$][\w$]*)\s*(?:===|==|!==|!=)\s*\1\b/,
    remediation:
      'Verify both operands of the comparison; use Number.isNaN() explicitly if checking for NaN.',
    confidence: 0.78,
  },
];

export function detectStaticIssues(files: readonly SourceFileInput[]): RawIssueFinding[] {
  const findings: RawIssueFinding[] = [];

  for (const file of files) {
    const filePath = file.path.trim() || 'unknown';
    const lines = file.content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) {
        continue;
      }

      for (const rule of STATIC_RULES) {
        if (rule.pattern.test(line)) {
          findings.push({
            title: rule.title,
            description: rule.description,
            source: 'static',
            category: rule.category,
            suggestedSeverity: rule.severity,
            filePath,
            lineStart: i + 1,
            lineEnd: i + 1,
            reproduction: `Inspect ${filePath}:${i + 1} and exercise the code path with null, empty, or malformed input.`,
            evidence: [
              {
                type: 'code_snippet',
                summary: `Matched static rule (${rule.category}) at ${filePath}:${i + 1}`,
                detail: trimmed.slice(0, 240),
                filePath,
                line: i + 1,
              },
            ],
            remediation: rule.remediation,
            baseConfidence: rule.confidence,
            hasRuntimeFailure: false,
            hasKnownVulnerability: false,
            metadata: { ruleCategory: rule.category },
          });
        }
      }

      // Check unreachable statement immediately following a standalone return/throw inside same block
      if (/^(?:return\b[^;]*;|throw\b[^;]*;)\s*$/.test(trimmed)) {
        const nextLine = lines[i + 1]?.trim() ?? '';
        if (
          nextLine.length > 0 &&
          !nextLine.startsWith('}') &&
          !nextLine.startsWith('//') &&
          !nextLine.startsWith('#') &&
          !nextLine.startsWith('case ') &&
          !nextLine.startsWith('default:') &&
          !nextLine.startsWith('catch') &&
          !nextLine.startsWith('finally')
        ) {
          findings.push({
            title: 'Potentially unreachable code after return/throw',
            description:
              'A statement immediately follows an unconditional return or throw and may never execute.',
            source: 'static',
            category: 'logic-inconsistency',
            suggestedSeverity: 'low',
            filePath,
            lineStart: i + 2,
            lineEnd: i + 2,
            reproduction: `Review control flow in ${filePath} lines ${i + 1}-${i + 2}.`,
            evidence: [
              {
                type: 'code_snippet',
                summary: `Statement follows return/throw at ${filePath}:${i + 1}`,
                detail: `${trimmed} -> ${nextLine}`.slice(0, 240),
                filePath,
                line: i + 2,
              },
            ],
            remediation: 'Remove the dead statement or guard the preceding return/throw with a condition.',
            baseConfidence: 0.62,
            hasRuntimeFailure: false,
            hasKnownVulnerability: false,
            metadata: { ruleCategory: 'unreachable-code' },
          });
        }
      }
    }
  }

  return findings;
}
