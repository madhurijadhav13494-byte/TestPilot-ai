import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from '../adapter.types';

const PYTEST_ALIASES = ['py.test', 'python-pytest'] as const;
const PYTEST_MATCH_SET = new Set(['pytest', ...PYTEST_ALIASES].map(normalizeAdapterToken));

export function parsePytestOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const results: ParsedAdapterTestResult[] = [];
  const combined = `${stdout}\n${stderr}`;
  const lineRegex = /^(PASSED|FAILED|ERROR|SKIPPED)\s+([^\s]+)(?:\s+-\s+(.+))?$/;

  for (const rawLine of combined.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = line.match(lineRegex);
    if (match) {
      const rawStatus = match[1];
      const nodeId = match[2];
      const message = match[3]?.trim() ?? null;
      const file = nodeId.includes('::') ? nodeId.split('::')[0] : nodeId;
      const status: ParsedAdapterTestResult['status'] =
        rawStatus === 'PASSED'
          ? 'passed'
          : rawStatus === 'SKIPPED'
            ? 'skipped'
            : rawStatus === 'ERROR'
              ? 'error'
              : 'failed';
      results.push({
        name: nodeId,
        file,
        status,
        durationMs: 0,
        errorMessage: status === 'failed' || status === 'error' ? message : null,
        stackTrace: null,
      });
    }
  }

  return summarizeParsedResults(results);
}

export const pytestAdapter: FrameworkAdapter = {
  id: 'pytest',
  displayName: 'Pytest',
  language: 'python',
  environmentId: 'python-3.12',
  dockerfilePath: 'workers/environments/python/Dockerfile',
  aliases: PYTEST_ALIASES,
  discoveryCommand: ['pytest', '--collect-only', '-q'],
  fileExtensions: ['.py'],
  testFilePatterns: ['test_*.py', '*_test.py'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0 ? ['pytest', '-q'] : ['pytest', '-q', ...clean];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && PYTEST_MATCH_SET.has(norm);
  },
  parseOutput: parsePytestOutput,
};
