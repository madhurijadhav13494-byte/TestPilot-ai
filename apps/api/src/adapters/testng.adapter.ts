import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from './adapter.types';

const TESTNG_ALIASES = ['test-ng', 'java-testng'] as const;
const TESTNG_MATCH_SET = new Set(['testng', ...TESTNG_ALIASES].map(normalizeAdapterToken));

export function parseTestngOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const results: ParsedAdapterTestResult[] = [];
  const lineRegex = /^(PASSED|FAILED|SKIPPED):\s+([^\s]+)$/;
  for (const rawLine of `${stdout}\n${stderr}`.split(/\r?\n/)) {
    const match = rawLine.trim().match(lineRegex);
    if (match) {
      const status: ParsedAdapterTestResult['status'] =
        match[1] === 'PASSED' ? 'passed' : match[1] === 'SKIPPED' ? 'skipped' : 'failed';
      results.push({
        name: match[2],
        file: null,
        status,
        durationMs: 0,
        errorMessage: status === 'failed' ? 'TestNG test failed' : null,
        stackTrace: null,
      });
    }
  }
  return summarizeParsedResults(results);
}

export const testngAdapter: FrameworkAdapter = {
  id: 'testng',
  displayName: 'TestNG',
  language: 'java',
  environmentId: 'java-21',
  dockerfilePath: 'workers/environments/java/Dockerfile',
  aliases: TESTNG_ALIASES,
  discoveryCommand: ['mvn', '-q', 'test-compile'],
  fileExtensions: ['.java'],
  testFilePatterns: ['*Test.java', 'testng.xml'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0
      ? ['mvn', '-q', 'test', '-Dgroups=testng']
      : ['mvn', '-q', 'test', '-Dgroups=testng', `-Dtest=${clean.join(',')}`];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && TESTNG_MATCH_SET.has(norm);
  },
  parseOutput: parseTestngOutput,
};
