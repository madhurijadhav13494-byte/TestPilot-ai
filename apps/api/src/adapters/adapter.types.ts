import type { ExecutionEnvironmentId } from '../execution/execution.types';

export interface ParsedAdapterTestResult {
  name: string;
  file: string | null;
  status: 'passed' | 'failed' | 'skipped' | 'error';
  durationMs: number;
  errorMessage: string | null;
  stackTrace: string | null;
}

export interface ParsedAdapterOutput {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  testResults: ParsedAdapterTestResult[];
}

export interface FrameworkAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly language: 'python' | 'node' | 'java' | 'go' | string;
  readonly environmentId: ExecutionEnvironmentId;
  readonly dockerfilePath: string;
  readonly aliases: readonly string[];
  readonly discoveryCommand: readonly string[];
  readonly fileExtensions?: readonly string[];
  readonly testFilePatterns?: readonly string[];
  buildRunCommand(targets: readonly string[]): string[];
  matches(frameworkHint: string): boolean;
  parseOutput?(stdout: string, stderr?: string): ParsedAdapterOutput;
}

export function normalizeAdapterToken(value: string): string {
  return value.trim().toLowerCase().replace(/[_\s]+/g, '-');
}

export function cleanAdapterTargets(targets: readonly string[]): string[] {
  return targets.map((t) => t.trim()).filter((t) => t.length > 0);
}

export function emptyParsedOutput(): ParsedAdapterOutput {
  return { total: 0, passed: 0, failed: 0, skipped: 0, testResults: [] };
}

export function summarizeParsedResults(
  testResults: ParsedAdapterTestResult[],
): ParsedAdapterOutput {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of testResults) {
    if (r.status === 'passed') passed += 1;
    else if (r.status === 'skipped') skipped += 1;
    else failed += 1;
  }
  return {
    total: testResults.length,
    passed,
    failed,
    skipped,
    testResults,
  };
}
