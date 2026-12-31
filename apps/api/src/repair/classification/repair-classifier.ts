import type { AnalyzedFailure } from '../analysis';
import type { RepairClassification } from '../repair.types';

export interface ClassificationResult {
  classification: RepairClassification;
  confidence: number;
  rationale: string;
  recommendedAction: string;
}

export function classifyTestFailure(analysis: AnalyzedFailure): ClassificationResult {
  const lower = analysis.combinedText.toLowerCase();

  // Environment checks first: network/DNS/infra/secrets/OOM/502/503
  const envScore =
    (/(econnrefused|enotfound|etimedout|connection refused|dns lookup|network unreachable)/.test(lower) ? 3 : 0) +
    (/(enospc|out of memory|oomkilled|permission denied|eacces|docker daemon)/.test(lower) ? 3 : 0) +
    (/(missing env|environment variable|undefined secret|api key missing|502|503|504)/.test(lower) ? 2 : 0) +
    (analysis.evidence.some((e) => e.type === 'environment') ? 2 : 0);

  // Broken test checks: stale selectors, snapshots, outdated assertions, mocks
  const brokenTestScore =
    (/(selector|locator|strict mode violation|element.*not found|detached from dom|tohavesnapshot|snapshot)/.test(lower) ? 3 : 0) +
    (/(mock|stub|spy|fixture|tohavebeencalled)/.test(lower) ? 2 : 0) +
    (/(timeout|timed out|exceeded.*ms)/.test(lower) ? 1 : 0) +
    (analysis.incorrectAssumptions.some((a) => a.kind === 'stale_selector') ? 2 : 0);

  // Application bug checks: null/type errors, 500 internal errors, arithmetic/business assertion failures
  const bugScore =
    (/(typeerror|referenceerror|nullpointer|cannot read propert|undefined is not|nonetype)/.test(lower) ? 3 : 0) +
    (/(500 internal server error|unhandled exception|syntaxerror|rangeerror|division by zero)/.test(lower) ? 3 : 0) +
    (analysis.errorType === 'AssertionError' ? 2 : 0) +
    (analysis.expectedValue !== null && analysis.actualValue !== null ? 1 : 0);

  if (envScore >= brokenTestScore && envScore >= bugScore && envScore >= 2) {
    return {
      classification: 'environment',
      confidence: Math.min(0.96, 0.72 + envScore * 0.04),
      rationale:
        'Failure signals indicate an infrastructure, network, secret, or runtime environment issue rather than a code or assertion defect.',
      recommendedAction:
        'Verify service readiness, environment variables, and worker resource limits before re-running.',
    };
  }

  if (brokenTestScore >= bugScore && brokenTestScore >= 2) {
    return {
      classification: 'broken_test',
      confidence: Math.min(0.94, 0.7 + brokenTestScore * 0.04),
      rationale:
        'Evidence points to a stale selector, snapshot, mock, or timing assumption inside the test itself.',
      recommendedAction:
        'Review the proposed test patch diff and approve it for human review and re-run (never auto-merged).',
    };
  }

  return {
    classification: 'bug',
    confidence: Math.min(0.95, 0.68 + bugScore * 0.05),
    rationale:
      'Runtime exception or assertion mismatch indicates a probable application defect affecting expected behavior.',
    recommendedAction:
      'Fix the root cause in application code and review the proposed guard/patch before re-running.',
  };
}
