import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from '../adapter.types';

const JEST_ALIASES = ['jest-js', 'jest-ts'] as const;
const JEST_MATCH_SET = new Set(['jest', ...JEST_ALIASES].map(normalizeAdapterToken));

export function parseJestOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const trimmed = stdout.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        testResults?: Array<{
          name?: string;
          assertionResults?: Array<{
            fullName?: string;
            title?: string;
            status?: string;
            duration?: number;
            failureMessages?: string[];
          }>;
        }>;
      };
      const results: ParsedAdapterTestResult[] = [];
      for (const suite of parsed.testResults ?? []) {
        for (const a of suite.assertionResults ?? []) {
          const raw = (a.status ?? '').toLowerCase();
          const status: ParsedAdapterTestResult['status'] =
            raw === 'passed'
              ? 'passed'
              : raw === 'pending' || raw === 'skipped' || raw === 'todo'
                ? 'skipped'
                : 'failed';
          const failures = Array.isArray(a.failureMessages) ? a.failureMessages : [];
          results.push({
            name: a.fullName ?? a.title ?? 'unnamed test',
            file: suite.name ?? null,
            status,
            durationMs: typeof a.duration === 'number' ? a.duration : 0,
            errorMessage: failures.length > 0 ? failures[0].split('\n')[0] : null,
            stackTrace: failures.length > 0 ? failures.join('\n') : null,
          });
        }
      }
      return summarizeParsedResults(results);
    } catch {
      // Fall through to line-based parsing
    }
  }

  const results: ParsedAdapterTestResult[] = [];
  const lineRegex = /^(PASS|FAIL)\s+(.+)$/;
  for (const rawLine of `${stdout}\n${stderr}`.split(/\r?\n/)) {
    const match = rawLine.trim().match(lineRegex);
    if (match) {
      results.push({
        name: match[2].trim(),
        file: match[2].trim(),
        status: match[1] === 'PASS' ? 'passed' : 'failed',
        durationMs: 0,
        errorMessage: match[1] === 'FAIL' ? 'Jest suite failed' : null,
        stackTrace: null,
      });
    }
  }
  return summarizeParsedResults(results);
}

export const jestAdapter: FrameworkAdapter = {
  id: 'jest',
  displayName: 'Jest',
  language: 'node',
  environmentId: 'node-22',
  dockerfilePath: 'workers/environments/node/Dockerfile',
  aliases: JEST_ALIASES,
  discoveryCommand: ['npx', 'jest', '--listTests'],
  fileExtensions: ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'],
  testFilePatterns: ['*.test.ts', '*.spec.ts', '*.test.js', '*.spec.js'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0 ? ['npx', 'jest', '--ci'] : ['npx', 'jest', '--ci', ...clean];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && JEST_MATCH_SET.has(norm);
  },
  parseOutput: parseJestOutput,
};
