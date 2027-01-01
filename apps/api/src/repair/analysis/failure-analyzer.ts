import type { IncorrectAssumption, RepairEvidenceItem } from '../repair.types';

export interface FailureAnalysisInput {
  testName: string;
  filePath: string | null;
  errorMessage: string | null;
  stackTrace: string | null;
  logs: string[];
  sourceContent?: string | null;
  testContent?: string | null;
}

export interface AnalyzedFailure {
  errorType: string;
  filePath: string;
  lineNumber: number | null;
  expectedValue: string | null;
  actualValue: string | null;
  sourceExcerpt: string | null;
  incorrectAssumptions: IncorrectAssumption[];
  evidence: RepairEvidenceItem[];
  combinedText: string;
}

function extractErrorType(text: string): string {
  const match = text.match(
    /\b(AssertionError|TypeError|ReferenceError|SyntaxError|RangeError|TimeoutError|KeyError|ValueError|AttributeError|ConnectionRefusedError|ECONNREFUSED|ENOTFOUND|NullPointerException)\b/,
  );
  if (match) return match[1];
  if (/expected .* (got|received|to equal|to be)/i.test(text)) return 'AssertionError';
  if (/timeout|timed out/i.test(text)) return 'TimeoutError';
  return 'TestFailure';
}

function extractLocation(
  stackTrace: string | null,
  fallbackFile: string | null,
): { filePath: string; lineNumber: number | null } {
  if (stackTrace) {
    // Python: File "path.py", line 42
    const pyMatch = stackTrace.match(/File "([^"]+)", line (\d+)/);
    if (pyMatch) {
      return { filePath: pyMatch[1], lineNumber: Number(pyMatch[2]) };
    }
    // JS/TS: path.ts:42:10
    const jsMatch = stackTrace.match(/([a-zA-Z0-9_./-]+\.(?:ts|tsx|js|jsx|py|java|go)):(\d+)/);
    if (jsMatch) {
      return { filePath: jsMatch[1], lineNumber: Number(jsMatch[2]) };
    }
  }
  return { filePath: fallbackFile ?? 'unknown', lineNumber: null };
}

function extractExpectedActual(text: string): {
  expectedValue: string | null;
  actualValue: string | null;
} {
  const patterns: RegExp[] = [
    /expected\s+(.+?)\s+(?:but\s+)?(?:got|received)\s+([^\n,;]+)/i,
    /Expected:\s*([^\n]+)\s*\n\s*Received:\s*([^\n]+)/i,
    /assert\s+([^\n=]+)==\s*([^\n]+)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      return {
        expectedValue: match[1].trim().slice(0, 120),
        actualValue: match[2].trim().slice(0, 120),
      };
    }
  }
  return { expectedValue: null, actualValue: null };
}

function extractSourceExcerpt(
  content: string | null | undefined,
  lineNumber: number | null,
): string | null {
  if (!content || content.trim().length === 0) return null;
  const lines = content.split(/\r?\n/);
  if (lineNumber && lineNumber > 0) {
    const start = Math.max(0, lineNumber - 3);
    if (start < lines.length) {
      const end = Math.min(lines.length, lineNumber + 2);
      return lines
        .slice(start, end)
        .map((line, i) => `${start + i + 1}: ${line}`)
        .join('\n');
    }
  }
  return lines
    .slice(0, Math.min(lines.length, 8))
    .map((line, i) => `${i + 1}: ${line}`)
    .join('\n');
}

export function analyzeTestFailure(input: FailureAnalysisInput): AnalyzedFailure {
  const combinedText = [
    input.errorMessage ?? '',
    input.stackTrace ?? '',
    ...input.logs.slice(-40),
  ]
    .filter(Boolean)
    .join('\n');

  const errorType = extractErrorType(combinedText);
  const { filePath, lineNumber } = extractLocation(input.stackTrace, input.filePath);
  const { expectedValue, actualValue } = extractExpectedActual(combinedText);
  const sourceExcerpt = extractSourceExcerpt(input.testContent ?? input.sourceContent, lineNumber);

  const evidence: RepairEvidenceItem[] = [];
  if (input.errorMessage) {
    evidence.push({
      type: errorType === 'AssertionError' ? 'assertion' : 'log',
      summary: `${errorType}: ${input.errorMessage.slice(0, 200)}`,
      detail: input.errorMessage,
    });
  }
  if (input.stackTrace) {
    evidence.push({
      type: 'stack_trace',
      summary: `Stack trace points to ${filePath}${lineNumber ? `:${lineNumber}` : ''}`,
      detail: input.stackTrace.slice(0, 1500),
    });
  }
  if (sourceExcerpt) {
    evidence.push({
      type: 'source_code',
      summary: `Source context around ${filePath}${lineNumber ? `:${lineNumber}` : ''}`,
      detail: sourceExcerpt,
    });
  }

  const envLine = input.logs.find((line) =>
    /(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|connection refused|dns|out of memory|ENOSPC|permission denied|missing env|rate limit|502 bad gateway|503 service unavailable)/i.test(
      line,
    ),
  );
  if (envLine) {
    evidence.push({
      type: 'environment',
      summary: `Environment signal detected: ${envLine.slice(0, 180)}`,
      detail: envLine,
    });
  } else if (input.logs.length > 0) {
    evidence.push({
      type: 'log',
      summary: `Captured ${input.logs.length} execution log line(s)`,
      detail: input.logs.slice(-5).join('\n'),
    });
  }

  const incorrectAssumptions: IncorrectAssumption[] = [];
  const lower = combinedText.toLowerCase();

  if (expectedValue !== null && actualValue !== null) {
    incorrectAssumptions.push({
      kind: 'expected_value_mismatch',
      summary: `Assumed output ${expectedValue}, but received ${actualValue}`,
      detail:
        'Verify whether the product behavior changed intentionally or the implementation regressed before updating the assertion.',
      confidence: 0.84,
    });
  }
  if (/selector|locator|getby|strict mode violation|not found in dom|element.*detached/i.test(lower)) {
    incorrectAssumptions.push({
      kind: 'stale_selector',
      summary: 'Test selector or locator assumption no longer matches rendered DOM',
      detail: 'Prefer stable data-testid or accessible role locators scoped to the container.',
      confidence: 0.88,
    });
  }
  if (/cannot read propert|undefined|nullpointer|noneType|typeerror/i.test(lower)) {
    incorrectAssumptions.push({
      kind: 'missing_null_guard',
      summary: 'Code assumed a non-null/defined object or property at runtime',
      detail: 'Add defensive null/undefined validation or verify upstream fixture initialization.',
      confidence: 0.86,
    });
  }
  if (/timeout|timed out|exceeded.*ms|deadlock/i.test(lower)) {
    incorrectAssumptions.push({
      kind: 'timeout_or_race',
      summary: 'Execution assumed an operation completes within a fixed wait budget',
      detail: 'Check for slow network/DB calls, missing await, or insufficient retry/readiness wait.',
      confidence: 0.78,
    });
  }
  if (/(econnrefused|enotfound|etimedout|connection refused|missing env|503|502|enospc)/i.test(lower)) {
    incorrectAssumptions.push({
      kind: 'environment_dependency',
      summary: 'Test assumed an external service, secret, or runtime resource was available',
      detail: 'Confirm container network health, environment variables, and service readiness before modifying code.',
      confidence: 0.9,
    });
  }
  if (/status code|schema|contract|snapshot|missing required field|keyerror/i.test(lower)) {
    incorrectAssumptions.push({
      kind: 'contract_drift',
      summary: 'Payload or API contract drifted from the test expectation',
      detail: 'Cross-check OpenAPI schema and recent backend changes.',
      confidence: 0.8,
    });
  }

  if (incorrectAssumptions.length === 0) {
    incorrectAssumptions.push({
      kind: 'assertion_assumption',
      summary: `Test "${input.testName}" encountered ${errorType}`,
      detail: 'Inspect the stack trace and compare fixture inputs against expected behavior.',
      confidence: 0.62,
    });
  }

  return {
    errorType,
    filePath,
    lineNumber,
    expectedValue,
    actualValue,
    sourceExcerpt,
    incorrectAssumptions,
    evidence,
    combinedText,
  };
}
