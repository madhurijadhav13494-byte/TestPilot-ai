import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from './adapter.types';

const JUNIT_ALIASES = ['junit5', 'junit4', 'maven', 'gradle'] as const;
const JUNIT_MATCH_SET = new Set(['junit', ...JUNIT_ALIASES].map(normalizeAdapterToken));

export function parseJunitOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const results: ParsedAdapterTestResult[] = [];
  const xmlMatches = stdout.matchAll(
    /<testcase\b[^>]*classname="([^"]+)"[^>]*name="([^"]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g,
  );
  for (const m of xmlMatches) {
    const classname = m[1];
    const name = m[2];
    const body = m[3] ?? '';
    const hasFailure = /<failure\b/.test(body);
    const hasError = /<error\b/.test(body);
    const hasSkipped = /<skipped\b/.test(body);
    const msgMatch = body.match(/message="([^"]*)"/);
    const status: ParsedAdapterTestResult['status'] = hasError
      ? 'error'
      : hasFailure
        ? 'failed'
        : hasSkipped
          ? 'skipped'
          : 'passed';
    results.push({
      name: `${classname}.${name}`,
      file: `${classname.replace(/\./g, '/')}.java`,
      status,
      durationMs: 0,
      errorMessage: hasFailure || hasError ? (msgMatch?.[1] ?? 'JUnit failure') : null,
      stackTrace: hasFailure || hasError ? body.trim() : null,
    });
  }

  if (results.length > 0) {
    return summarizeParsedResults(results);
  }

  for (const rawLine of `${stdout}\n${stderr}`.split(/\r?\n/)) {
    const failMatch = rawLine.match(/\[ERROR\]\s+([A-Za-z0-9_.$]+#?[A-Za-z0-9_]*)\s+Time elapsed:/);
    if (failMatch) {
      results.push({
        name: failMatch[1],
        file: null,
        status: 'failed',
        durationMs: 0,
        errorMessage: 'JUnit test failed',
        stackTrace: null,
      });
    }
  }
  return summarizeParsedResults(results);
}

export const junitAdapter: FrameworkAdapter = {
  id: 'junit',
  displayName: 'JUnit',
  language: 'java',
  environmentId: 'java-21',
  dockerfilePath: 'workers/environments/java/Dockerfile',
  aliases: JUNIT_ALIASES,
  discoveryCommand: ['mvn', '-q', 'test-compile'],
  fileExtensions: ['.java', '.kt'],
  testFilePatterns: ['*Test.java', '*Tests.java'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0 ? ['mvn', '-q', 'test'] : ['mvn', '-q', 'test', `-Dtest=${clean.join(',')}`];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && JUNIT_MATCH_SET.has(norm);
  },
  parseOutput: parseJunitOutput,
};
