import {
  cleanAdapterTargets,
  normalizeAdapterToken,
  summarizeParsedResults,
  type FrameworkAdapter,
  type ParsedAdapterOutput,
  type ParsedAdapterTestResult,
} from '../adapter.types';

const UNITTEST_ALIASES = ['python-unittest', 'py-unittest'] as const;
const UNITTEST_MATCH_SET = new Set(['unittest', ...UNITTEST_ALIASES].map(normalizeAdapterToken));

export function parseUnittestOutput(stdout: string, stderr = ''): ParsedAdapterOutput {
  const results: ParsedAdapterTestResult[] = [];
  const combined = `${stdout}\n${stderr}`;
  const lineRegex = /^([^\s]+)\s+\(([^)]+)\)\s+\.\.\.\s+(ok|FAIL|ERROR|skipped.*)$/;

  for (const rawLine of combined.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = line.match(lineRegex);
    if (match) {
      const testName = `${match[2]}.${match[1]}`;
      const rawStatus = match[3];
      const status: ParsedAdapterTestResult['status'] =
        rawStatus === 'ok'
          ? 'passed'
          : rawStatus.startsWith('skipped')
            ? 'skipped'
            : rawStatus === 'ERROR'
              ? 'error'
              : 'failed';
      const moduleParts = match[2].split('.');
      const file = moduleParts.length > 1 ? `${moduleParts.slice(0, -1).join('/')}.py` : null;
      results.push({
        name: testName,
        file,
        status,
        durationMs: 0,
        errorMessage: status === 'failed' || status === 'error' ? rawStatus : null,
        stackTrace: null,
      });
    }
  }

  return summarizeParsedResults(results);
}

export const unittestAdapter: FrameworkAdapter = {
  id: 'unittest',
  displayName: 'Python Unittest',
  language: 'python',
  environmentId: 'python-3.12',
  dockerfilePath: 'workers/environments/python/Dockerfile',
  aliases: UNITTEST_ALIASES,
  discoveryCommand: ['python3', '-m', 'unittest', 'discover', '--help'],
  fileExtensions: ['.py'],
  testFilePatterns: ['test*.py'],
  buildRunCommand(targets: readonly string[]): string[] {
    const clean = cleanAdapterTargets(targets);
    return clean.length === 0
      ? ['python3', '-m', 'unittest', 'discover']
      : ['python3', '-m', 'unittest', 'discover', ...clean];
  },
  matches(frameworkHint: string): boolean {
    const norm = normalizeAdapterToken(frameworkHint);
    return norm.length > 0 && UNITTEST_MATCH_SET.has(norm);
  },
  parseOutput: parseUnittestOutput,
};
