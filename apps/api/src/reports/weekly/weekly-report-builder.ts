import type { WeeklyQualityMetrics, WeeklyTopFailingRepository } from '../reports.types';

export interface WeeklyReportInputs {
  organizationName: string;
  periodStart: string;
  periodEnd: string;
  activeRepositories: number;
  totalExecutions: number;
  completedExecutions: number;
  failedExecutions: number;
  timeoutExecutions: number;
  cancelledExecutions: number;
  previousTotalExecutions: number;
  previousCompletedExecutions: number;
  totalTestCases: number;
  passedTestCases: number;
  failedTestCases: number;
  skippedTestCases: number;
  averageDurationMs: number;
  openIssuesCount: number;
  newIssuesCount: number;
  criticalIssuesCount: number;
  latestCoveragePercent: number | null;
  prSummariesCount: number;
  topFailingRepositories: WeeklyTopFailingRepository[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildWeeklyQualitySummary(input: WeeklyReportInputs): {
  metrics: WeeklyQualityMetrics;
  summaryText: string;
} {
  const terminalExecutions =
    input.completedExecutions +
    input.failedExecutions +
    input.timeoutExecutions +
    input.cancelledExecutions;
  const passRatePercent =
    terminalExecutions > 0
      ? round1((input.completedExecutions / terminalExecutions) * 100)
      : 0;
  const previousPassRatePercent =
    input.previousTotalExecutions > 0
      ? round1((input.previousCompletedExecutions / input.previousTotalExecutions) * 100)
      : null;
  const passRateDeltaPercent =
    previousPassRatePercent !== null
      ? round1(passRatePercent - previousPassRatePercent)
      : null;

  const metrics: WeeklyQualityMetrics = {
    activeRepositories: input.activeRepositories,
    totalExecutions: input.totalExecutions,
    completedExecutions: input.completedExecutions,
    failedExecutions: input.failedExecutions,
    timeoutExecutions: input.timeoutExecutions,
    cancelledExecutions: input.cancelledExecutions,
    passRatePercent,
    previousPassRatePercent,
    passRateDeltaPercent,
    totalTestCases: input.totalTestCases,
    passedTestCases: input.passedTestCases,
    failedTestCases: input.failedTestCases,
    skippedTestCases: input.skippedTestCases,
    averageDurationMs: Math.round(input.averageDurationMs),
    openIssuesCount: input.openIssuesCount,
    newIssuesCount: input.newIssuesCount,
    criticalIssuesCount: input.criticalIssuesCount,
    latestCoveragePercent:
      input.latestCoveragePercent !== null ? round1(input.latestCoveragePercent) : null,
    prSummariesCount: input.prSummariesCount,
    topFailingRepositories: input.topFailingRepositories,
  };

  const startLabel = input.periodStart.slice(0, 10);
  const endLabel = input.periodEnd.slice(0, 10);
  const trendNote =
    passRateDeltaPercent === null
      ? 'no prior-week baseline'
      : passRateDeltaPercent >= 0
        ? `+${passRateDeltaPercent}% vs prior week`
        : `${passRateDeltaPercent}% vs prior week`;
  const coverageNote =
    metrics.latestCoveragePercent !== null
      ? `${metrics.latestCoveragePercent}%`
      : 'not recorded';

  const summaryText = [
    `Weekly Quality Report for ${input.organizationName} (${startLabel} to ${endLabel}).`,
    `Ran ${metrics.totalExecutions} execution(s) across ${metrics.activeRepositories} active repository(ies) with a ${metrics.passRatePercent}% pass rate (${trendNote}).`,
    `Test cases: ${metrics.passedTestCases} passed, ${metrics.failedTestCases} failed, ${metrics.skippedTestCases} skipped (avg duration ${Math.round(metrics.averageDurationMs / 1000)}s).`,
    `Issues: ${metrics.openIssuesCount} open (${metrics.newIssuesCount} new this week, ${metrics.criticalIssuesCount} critical). Latest coverage: ${coverageNote}.`,
    `PR test summaries delivered: ${metrics.prSummariesCount}.`,
  ].join(' ');

  return { metrics, summaryText };
}

export function getDefaultWeeklyPeriod(referenceDate: Date = new Date()): {
  periodStart: Date;
  periodEnd: Date;
} {
  // End at the most recent completed UTC day boundary (or now if generating live for current week)
  const end = new Date(referenceDate.getTime());
  end.setUTCMilliseconds(0);
  const start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  return { periodStart: start, periodEnd: end };
}
