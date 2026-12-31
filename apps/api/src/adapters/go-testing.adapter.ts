import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from './adapter.types';

const GO_TEST_ALIASES = ['go', 'gotest', 'golang-test', 'testing'] as const;
const GO_TEST_MATCH_SET = new Set(['go-test', ...GO_TEST_ALIASES].map(normalizeAdapterToken));

export function parseGoTestOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const results: ParsedAdapterTestResult[] = [];
  const combined = `${stdout}\n${stderr}`;

  for (const rawLine of combined.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('{')) {
      try {
        const evt = JSON.parse(line) as {
          Action?: string;
          Package?: string;
          Test?: string;
          Elapsed?: number;
          Output?: string;
        };
        if (evt.Test && (evt.Action === 'pass' || evt.Action === 'fail' || evt.Action === 'skip')) {
          results.push({
            name: evt.Package ? `${evt.Package}.${evt.Test}` : evt.Test,
            file: null,
            status: evt.Action === 'pass' ? 'passed' : evt.Action === 'skip' ? 'skipped' : 'failed',
            durationMs: typeof evt.Elapsed === 'number' ? Math.round(evt.Elapsed * 1000) : 0,
            errorMessage: evt.Action === 'fail' ? (evt.Output?.trim() ?? 'Go test failed') : null,
            stackTrace: null,
          });
        }
        continue;
      } catch {
        // Ignore malformed JSON lines
      }
    }

    const match = line.match(/^---\s+(PASS|FAIL|SKIP):\s+([^\s]+)\s+\(([\d.]+)s\)/);
    if (match) {
      results.push({
        name: match[2],
        file: null,
        status: match[1] === 'PASS' ? 'passed' : match[1] === 'SKIP' ? 'skipped' : 'failed',
        durationMs: Math.round(Number(match[3]) * 1000),
        errorMessage: match[1] === 'FAIL' ? 'Go test failed' : null,
        stackTrace: null,
      });
    }
  }

  return summarizeParsedResults(results);
}

export const goTestingAdapter: FrameworkAdapter = {
  id: 'go-test',
  displayName: 'Go testing',
  language: 'go',
  environmentId: 'go-1.23',
  dockerfilePath: 'workers/environments/go/Dockerfile',
  aliases: GO_TEST_ALIASES,
  discoveryCommand: ['go', 'test', '-list', '.', './...'],
  fileExtensions: ['.go'],
  testFilePatterns: ['*_test.go'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0
      ? ['go', 'test', '-json', './...']
      : ['go', 'test', '-json', './...', ...clean];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && GO_TEST_MATCH_SET.has(norm);
  },
  parseOutput: parseGoTestOutput,
};
