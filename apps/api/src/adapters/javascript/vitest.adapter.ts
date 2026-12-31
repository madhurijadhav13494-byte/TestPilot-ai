import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from '../adapter.types';

const VITEST_ALIASES = ['vite-test', 'vitest-js', 'vitest-ts'] as const;
const VITEST_MATCH_SET = new Set(['vitest', ...VITEST_ALIASES].map(normalizeAdapterToken));

export function parseVitestOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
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
      // Fall through to text parsing
    }
  }

  const results: ParsedAdapterTestResult[] = [];
  const lineRegex = /^([✓×↓])\s+(.+?)(?:\s+\((\d+)ms\))?$/;
  for (const rawLine of `${stdout}\n${stderr}`.split(/\r?\n/)) {
    const match = rawLine.trim().match(lineRegex);
    if (match) {
      const symbol = match[1];
      const status: ParsedAdapterTestResult['status'] =
        symbol === '✓' ? 'passed' : symbol === '↓' ? 'skipped' : 'failed';
      results.push({
        name: match[2].trim(),
        file: null,
        status,
        durationMs: match[3] ? Number(match[3]) : 0,
        errorMessage: status === 'failed' ? 'Vitest test failed' : null,
        stackTrace: null,
      });
    }
  }
  return summarizeParsedResults(results);
}

export const vitestAdapter: FrameworkAdapter = {
  id: 'vitest',
  displayName: 'Vitest',
  language: 'node',
  environmentId: 'node-22',
  dockerfilePath: 'workers/environments/node/Dockerfile',
  aliases: VITEST_ALIASES,
  discoveryCommand: ['npx', 'vitest', 'list'],
  fileExtensions: ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts'],
  testFilePatterns: ['*.test.ts', '*.spec.ts', '*.test.tsx', '*.spec.tsx'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0 ? ['npx', 'vitest', 'run'] : ['npx', 'vitest', 'run', ...clean];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && VITEST_MATCH_SET.has(norm);
  },
  parseOutput: parseVitestOutput,
};
