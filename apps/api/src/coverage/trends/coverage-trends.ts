import type {
  CoverageComparisonDelta,
  CoverageMetrics,
  CoverageReportResponse,
  CoverageTrendPoint,
  ModuleCoverageItem,
  QualityScorecard,
  QualitySignalItem,
} from '../coverage.types';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function compareCoverageReports(
  current: { commitSha: string | null; metrics: CoverageMetrics; modules: ModuleCoverageItem[] },
  previous: {
    id: string;
    commitSha: string | null;
    createdAt: string;
    metrics: CoverageMetrics;
    modules: ModuleCoverageItem[];
  } | null,
): CoverageComparisonDelta | null {
  if (!previous) return null;

  const lineDeltaPercent = round1(current.metrics.line.percent - previous.metrics.line.percent);
  const branchDeltaPercent = round1(
    current.metrics.branch.percent - previous.metrics.branch.percent,
  );
  const functionDeltaPercent = round1(
    current.metrics.function.percent - previous.metrics.function.percent,
  );
  const moduleDeltaPercent = round1(
    current.metrics.module.percent - previous.metrics.module.percent,
  );
  const overallDeltaPercent = round1(
    current.metrics.overallPercent - previous.metrics.overallPercent,
  );

  const prevByModule = new Map(previous.modules.map((m) => [m.module, m]));
  const regressedModules: Array<{ module: string; deltaPercent: number }> = [];
  const improvedModules: Array<{ module: string; deltaPercent: number }> = [];

  for (const mod of current.modules) {
    const prevMod = prevByModule.get(mod.module);
    if (!prevMod) continue;
    const delta = round1(mod.line.percent - prevMod.line.percent);
    if (delta < 0) regressedModules.push({ module: mod.module, deltaPercent: delta });
    else if (delta > 0) improvedModules.push({ module: mod.module, deltaPercent: delta });
  }

  regressedModules.sort((a, b) => a.deltaPercent - b.deltaPercent);
  improvedModules.sort((a, b) => b.deltaPercent - a.deltaPercent);

  const direction: CoverageComparisonDelta['direction'] =
    overallDeltaPercent > 0.05
      ? 'improved'
      : overallDeltaPercent < -0.05
        ? 'regressed'
        : 'unchanged';

  return {
    previousReportId: previous.id,
    previousCommitSha: previous.commitSha,
    currentCommitSha: current.commitSha,
    previousCreatedAt: previous.createdAt,
    lineDeltaPercent,
    branchDeltaPercent,
    functionDeltaPercent,
    moduleDeltaPercent,
    overallDeltaPercent,
    direction,
    regressedModules,
    improvedModules,
  };
}

export interface QualitySignalInputs {
  metrics: CoverageMetrics;
  testPassRatePercent: number;
  openConfirmedFailures: number;
  openHighSeverityIssues: number;
  e2ePassRatePercent?: number | null;
  branchCoverageAvailable?: boolean;
}

function scoreToGrade(score: number): QualityScorecard['grade'] {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

function signalStatus(
  value: number,
  strongMin: number,
  warnMin: number,
): QualitySignalItem['status'] {
  if (value >= strongMin) return 'strong';
  if (value >= warnMin) return 'warning';
  return 'critical';
}

export function buildQualityScorecard(input: QualitySignalInputs): QualityScorecard {
  const defectHealthScore = Math.max(
    0,
    Math.min(100, 100 - input.openConfirmedFailures * 12 - input.openHighSeverityIssues * 8),
  );
  const e2eScore =
    typeof input.e2ePassRatePercent === 'number'
      ? Math.max(0, Math.min(100, round1(input.e2ePassRatePercent)))
      : round1(input.testPassRatePercent);

  const signals: QualitySignalItem[] = [
    {
      id: 'line_coverage',
      label: 'Line Coverage',
      value: input.metrics.line.percent,
      unit: '%',
      weight: 0.2,
      status: signalStatus(input.metrics.line.percent, 80, 60),
      detail: `${input.metrics.line.covered}/${input.metrics.line.total} executable lines covered.`,
    },
    {
      id: 'branch_coverage',
      label: 'Branch Coverage',
      value: input.metrics.branch.percent,
      unit: '%',
      weight: 0.15,
      status: signalStatus(input.metrics.branch.percent, 75, 55),
      detail: `${input.metrics.branch.covered}/${input.metrics.branch.total} conditional branches covered.`,
    },
    {
      id: 'test_pass_rate',
      label: 'Test Execution Pass Rate',
      value: round1(input.testPassRatePercent),
      unit: '%',
      weight: 0.3,
      status: signalStatus(input.testPassRatePercent, 95, 80),
      detail: 'Share of executed test cases passing in the latest run.',
    },
    {
      id: 'defect_health',
      label: 'Open Defect Health',
      value: round1(defectHealthScore),
      unit: 'pts',
      weight: 0.25,
      status: signalStatus(defectHealthScore, 85, 65),
      detail: `${input.openConfirmedFailures} confirmed failure(s) and ${input.openHighSeverityIssues} high/critical open issue(s).`,
    },
    {
      id: 'journey_reliability',
      label: 'E2E / Journey Reliability',
      value: e2eScore,
      unit: '%',
      weight: 0.1,
      status: signalStatus(e2eScore, 90, 75),
      detail:
        typeof input.e2ePassRatePercent === 'number'
          ? 'Pass rate from the most recent browser E2E run.'
          : 'Estimated from test pass rate (no browser E2E run recorded yet).',
    },
  ];

  const overallScore = round1(signals.reduce((sum, s) => sum + s.value * s.weight, 0));
  const recommendations: string[] = [];

  if (input.metrics.line.percent < 80) {
    recommendations.push(
      `Increase line coverage from ${input.metrics.line.percent}% toward 80%+ by testing high-risk uncovered modules.`,
    );
  }
  if (input.metrics.branch.percent < 75 && input.metrics.branch.total > 0) {
    recommendations.push(
      `Add edge-case tests to lift branch coverage from ${input.metrics.branch.percent}% above 75%.`,
    );
  }
  if (input.testPassRatePercent < 95) {
    recommendations.push(
      `Triage failing tests immediately — execution pass rate is ${round1(input.testPassRatePercent)}%.`,
    );
  }
  if (input.openConfirmedFailures > 0) {
    recommendations.push(
      `Resolve ${input.openConfirmedFailures} open confirmed failure(s) before relying on coverage gains.`,
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Multi-signal quality gates are healthy; continue monitoring commit-to-commit deltas.',
    );
  }

  return {
    overallScore,
    grade: scoreToGrade(overallScore),
    coverageIsSoleMeasure: false,
    disclaimer:
      'Coverage is never used as the sole measure of software quality. This scorecard combines line/branch coverage with execution pass rate, confirmed failures, open severity risk, and E2E journey reliability.',
    signals,
    recommendations,
  };
}

export function buildCoverageTrends(reports: CoverageReportResponse[]): CoverageTrendPoint[] {
  return [...reports]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((report) => ({
      reportId: report.id,
      executionId: report.executionId,
      commitSha: report.commitSha,
      branch: report.branch,
      adapter: report.adapter,
      linePercent: report.metrics.line.percent,
      branchPercent: report.metrics.branch.percent,
      functionPercent: report.metrics.function.percent,
      modulePercent: report.metrics.module.percent,
      overallScore: report.scorecard.overallScore,
      grade: report.scorecard.grade,
      createdAt: report.createdAt,
    }));
}
