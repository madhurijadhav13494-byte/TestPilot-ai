import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from './adapter.types';

const PLAYWRIGHT_ALIASES = ['pw', 'playwright-test'] as const;
const PLAYWRIGHT_MATCH_SET = new Set(['playwright', ...PLAYWRIGHT_ALIASES].map(normalizeAdapterToken));

export function parsePlaywrightOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const trimmed = stdout.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        suites?: Array<{
          file?: string;
          specs?: Array<{
            title?: string;
            file?: string;
            tests?: Array<{
              expectedStatus?: string;
              results?: Array<{
                status?: string;
                duration?: number;
                error?: { message?: string; stack?: string };
              }>;
            }>;
          }>;
        }>;
      };
      const results: ParsedAdapterTestResult[] = [];
      for (const suite of parsed.suites ?? []) {
        for (const spec of suite.specs ?? []) {
          for (const testCase of spec.tests ?? []) {
            const lastResult = testCase.results?.[testCase.results.length - 1];
            const raw = (lastResult?.status ?? 'skipped').toLowerCase();
            const status: ParsedAdapterTestResult['status'] =
              raw === 'passed'
                ? 'passed'
                : raw === 'skipped'
                  ? 'skipped'
                  : raw === 'timedout'
                    ? 'error'
                    : 'failed';
            results.push({
              name: spec.title ?? 'playwright spec',
              file: spec.file ?? suite.file ?? null,
              status,
              durationMs: lastResult?.duration ?? 0,
              errorMessage: lastResult?.error?.message ?? null,
              stackTrace: lastResult?.error?.stack ?? null,
            });
          }
        }
      }
      return summarizeParsedResults(results);
    } catch {
      // Fall through to text parsing
    }
  }

  const results: ParsedAdapterTestResult[] = [];
  const lineRegex = /^\s*\d+\)\s+(.+?)\s+─+\s*$/;
  for (const rawLine of `${stdout}\n${stderr}`.split(/\r?\n/)) {
    const match = rawLine.match(lineRegex);
    if (match) {
      results.push({
        name: match[1].trim(),
        file: null,
        status: 'failed',
        durationMs: 0,
        errorMessage: 'Playwright test failed',
        stackTrace: null,
      });
    }
  }
  return summarizeParsedResults(results);
}

export const playwrightAdapter: FrameworkAdapter = {
  id: 'playwright',
  displayName: 'Playwright',
  language: 'node',
  environmentId: 'node-22',
  dockerfilePath: 'workers/environments/node/Dockerfile',
  aliases: PLAYWRIGHT_ALIASES,
  discoveryCommand: ['npx', 'playwright', 'test', '--list'],
  fileExtensions: ['.ts', '.js', '.mjs'],
  testFilePatterns: ['*.spec.ts', '*.e2e.ts', '*.spec.js'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0 ? ['npx', 'playwright', 'test'] : ['npx', 'playwright', 'test', ...clean];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && PLAYWRIGHT_MATCH_SET.has(norm);
  },
  parseOutput: parsePlaywrightOutput,
};
