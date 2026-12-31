import type {
  ExecutionStackTrace,
  ExecutionTestCaseResult,
} from '../../execution/execution.types';
import type { RawIssueFinding } from '../issues.types';

export interface RuntimeAnalysisInput {
  executionId: string;
  framework: string;
  status: string;
  error?: string | null;
  logs: readonly string[];
  testResults: readonly ExecutionTestCaseResult[];
  stackTraces: readonly ExecutionStackTrace[];
  slowTestThresholdMs?: number;
}

const MEMORY_PERF_PATTERNS: ReadonlyArray<{
  category: string;
  title: string;
  severity: RawIssueFinding['suggestedSeverity'];
  pattern: RegExp;
  remediation: string;
}> = [
  {
    category: 'memory',
    title: 'Out-of-memory or heap exhaustion detected',
    severity: 'critical',
    pattern: /out of memory|heap out of memory|MemoryError|OutOfMemoryError|oom[- ]?killed|cannot allocate memory/i,
    remediation:
      'Profile memory allocations, stream large datasets instead of buffering in memory, and verify worker memory limits.',
  },
  {
    category: 'performance',
    title: 'Execution timeout exceeded',
    severity: 'high',
    pattern: /timeout|timed out|ETIMEDOUT|DeadlineExceeded|exceeded.*ms/i,
    remediation:
      'Investigate blocking I/O, slow database queries, or unmocked network calls; split heavy suites or optimize hot paths.',
  },
];

const EXCEPTION_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  label: string;
  severity: RawIssueFinding['suggestedSeverity'];
}> = [
  { pattern: /\b(AssertionError|AssertionFailedError|assert\s+False|expect\()/i, label: 'assertion-failure', severity: 'high' },
  { pattern: /\b(TypeError|NullPointerException|AttributeError|nil pointer)\b/i, label: 'null-or-type-exception', severity: 'high' },
  { pattern: /\b(ReferenceError|NameError|KeyError|IndexError|IndexOutOfBoundsException)\b/i, label: 'reference-or-bounds-exception', severity: 'high' },
  { pattern: /\b(SyntaxError|IndentationError|ParseError)\b/i, label: 'syntax-exception', severity: 'critical' },
  { pattern: /\b(ZeroDivisionError|ArithmeticException|RangeError)\b/i, label: 'runtime-exception', severity: 'medium' },
];

export function extractLocationFromStackTrace(raw: string): { file: string | null; line: number | null } {
  // JS/TS: at fn (path/file.ts:12:4) or at path/file.ts:12
  const jsMatch = raw.match(/(?:at\s+[^\n(]+\(|at\s+)([A-Za-z0-9_./-]+\.[a-zA-Z0-9]+):(\d+)/);
  if (jsMatch) {
    return { file: jsMatch[1], line: Number(jsMatch[2]) };
  }
  // Python: File "path/file.py", line 42
  const pyMatch = raw.match(/File\s+"([^"]+)",\s+line\s+(\d+)/);
  if (pyMatch) {
    return { file: pyMatch[1], line: Number(pyMatch[2]) };
  }
  // Go: file.go:18:
  const goMatch = raw.match(/([A-Za-z0-9_./-]+\.go):(\d+)/);
  if (goMatch) {
    return { file: goMatch[1], line: Number(goMatch[2]) };
  }
  // Java: (File.java:24)
  const javaMatch = raw.match(/\(([A-Za-z0-9_./-]+\.java):(\d+)\)/);
  if (javaMatch) {
    return { file: javaMatch[1], line: Number(javaMatch[2]) };
  }
  return { file: null, line: null };
}

export function analyzeRuntimeFailures(input: RuntimeAnalysisInput): RawIssueFinding[] {
  const findings: RawIssueFinding[] = [];
  const slowThreshold = input.slowTestThresholdMs ?? 5000;
  const seenKeys = new Set<string>();

  // 1. Failed / errored test cases
  for (const tc of input.testResults) {
    if (tc.status === 'failed' || tc.status === 'error') {
      const text = `${tc.errorMessage ?? ''}\n${tc.stackTrace ?? ''}`;
      const matchedException = EXCEPTION_PATTERNS.find((e) => e.pattern.test(text));
      const locFromTrace = tc.stackTrace ? extractLocationFromStackTrace(tc.stackTrace) : { file: null, line: null };
      const filePath = tc.file ?? locFromTrace.file ?? '';
      const lineStart = locFromTrace.line;
      const category = matchedException?.label ?? (tc.status === 'error' ? 'runtime-exception' : 'assertion-failure');
      const severity = matchedException?.severity ?? (tc.status === 'error' ? 'high' : 'medium');
      const dedupeKey = `${filePath}:${lineStart ?? 0}:${tc.name}`;
      seenKeys.add(dedupeKey);

      findings.push({
        title: `Failed test: ${tc.name}`,
        description:
          tc.errorMessage?.trim() ||
          `Test "${tc.name}" failed with status "${tc.status}" during execution ${input.executionId}.`,
        source: 'runtime',
        category,
        suggestedSeverity: severity,
        filePath,
        lineStart,
        lineEnd: lineStart,
        reproduction: `Re-run ${input.framework} targeting "${filePath || tc.name}" from execution ${input.executionId}.`,
        evidence: [
          {
            type: category === 'assertion-failure' ? 'assertion' : 'stack_trace',
            summary: tc.errorMessage?.trim() || `${tc.name} exited with ${tc.status}`,
            detail: tc.stackTrace?.slice(0, 800) ?? undefined,
            filePath: filePath || null,
            line: lineStart,
          },
        ],
        remediation:
          category === 'assertion-failure'
            ? 'Compare actual vs expected output in the failing assertion and update either the defective implementation or the stale test oracle.'
            : 'Inspect the stack trace at the reported file/line, fix the unhandled exception, and add a targeted regression test.',
        baseConfidence: 0.94,
        hasRuntimeFailure: true,
        hasKnownVulnerability: false,
        metadata: {
          testName: tc.name,
          testStatus: tc.status,
          durationMs: tc.durationMs,
        },
      });
    } else if (tc.durationMs >= slowThreshold) {
      findings.push({
        title: `Slow test performance: ${tc.name} (${tc.durationMs}ms)`,
        description: `Test "${tc.name}" took ${tc.durationMs}ms, exceeding the ${slowThreshold}ms performance threshold.`,
        source: 'runtime',
        category: 'performance',
        suggestedSeverity: 'low',
        filePath: tc.file ?? '',
        lineStart: null,
        lineEnd: null,
        reproduction: `Run "${tc.name}" with timing output enabled to reproduce latency.`,
        evidence: [
          {
            type: 'metric',
            summary: `Duration ${tc.durationMs}ms >= threshold ${slowThreshold}ms`,
            filePath: tc.file ?? null,
            line: null,
          },
        ],
        remediation:
          'Mock slow external dependencies, reuse shared test fixtures, or reduce unnecessary waits/sleeps.',
        baseConfidence: 0.78,
        hasRuntimeFailure: false,
        hasKnownVulnerability: false,
        metadata: { durationMs: tc.durationMs, thresholdMs: slowThreshold },
      });
    }
  }

  // 2. Stack traces not already captured via testResults
  for (const st of input.stackTraces) {
    const loc = st.file ? { file: st.file, line: st.line } : extractLocationFromStackTrace(st.raw);
    const key = `${loc.file ?? ''}:${loc.line ?? 0}:${st.testName}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const matchedException = EXCEPTION_PATTERNS.find((e) =>
      e.pattern.test(`${st.message}\n${st.raw}`),
    );
    findings.push({
      title: `Runtime stack trace in ${st.testName || loc.file || 'execution'}`,
      description: st.message || 'Unhandled exception captured in execution stack trace.',
      source: 'runtime',
      category: matchedException?.label ?? 'runtime-exception',
      suggestedSeverity: matchedException?.severity ?? 'high',
      filePath: loc.file ?? '',
      lineStart: loc.line,
      lineEnd: loc.line,
      reproduction: `Re-run ${input.framework} test "${st.testName}" to reproduce the stack trace.`,
      evidence: [
        {
          type: 'stack_trace',
          summary: st.message,
          detail: st.raw.slice(0, 800),
          filePath: loc.file,
          line: loc.line,
        },
      ],
      remediation:
        'Trace the top application frame in the stack trace, add defensive checks or fix the root defect, and re-run.',
      baseConfidence: 0.92,
      hasRuntimeFailure: true,
      hasKnownVulnerability: false,
      metadata: { testName: st.testName },
    });
  }

  // 3. Memory / timeout / crash signals in logs and top-level error
  const logHaystack = [...input.logs, ...(input.error ? [input.error] : [])].join('\n');
  for (const rule of MEMORY_PERF_PATTERNS) {
    const match = logHaystack.match(rule.pattern);
    if (match) {
      findings.push({
        title: rule.title,
        description: `Execution ${input.executionId} reported a ${rule.category} signal: "${match[0]}".`,
        source: 'runtime',
        category: rule.category,
        suggestedSeverity: rule.severity,
        filePath: '',
        lineStart: null,
        lineEnd: null,
        reproduction: `Re-run execution ${input.executionId} under the same worker resource limits and inspect logs.`,
        evidence: [
          {
            type: 'log',
            summary: `Matched ${rule.category} signal: ${match[0]}`,
            detail: logHaystack.slice(0, 400),
          },
        ],
        remediation: rule.remediation,
        baseConfidence: 0.89,
        hasRuntimeFailure: true,
        hasKnownVulnerability: false,
      });
    }
  }

  return findings;
}
