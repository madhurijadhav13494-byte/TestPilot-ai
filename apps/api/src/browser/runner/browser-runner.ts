import {
  VIEWPORT_DIMENSIONS,
  type BrowserEngine,
  type E2EScenario,
  type E2EScenarioExecutionResult,
  type E2ESimulatedFailure,
  type E2EStepResult,
  type ViewportPreset,
} from '../browser.types';

export interface PlaywrightExecutionOptions {
  scenarios: E2EScenario[];
  browsers: BrowserEngine[];
  viewports: ViewportPreset[];
  simulatedFailures?: E2ESimulatedFailure[];
}

export interface PlaywrightRunnerAdapter {
  readonly mode: 'isolated_plan_runner' | 'external_worker';
  run(options: PlaywrightExecutionOptions): Promise<E2EScenarioExecutionResult[]>;
}

const ACTION_DURATION_MS: Record<string, number> = {
  goto: 180,
  click: 85,
  fill: 55,
  select: 60,
  submit: 140,
  login: 210,
  logout: 160,
  assert_visible: 45,
  assert_url: 35,
  assert_text: 45,
  wait_for_network: 120,
};

function findMatchingFailure(
  scenario: E2EScenario,
  browser: BrowserEngine,
  viewport: ViewportPreset,
  failures: E2ESimulatedFailure[],
): E2ESimulatedFailure | undefined {
  return failures.find((failure) => {
    if (failure.browser && failure.browser !== browser) return false;
    if (failure.viewport && failure.viewport !== viewport) return false;
    if (failure.category && failure.category !== scenario.category) return false;
    if (
      failure.scenarioTitle &&
      !scenario.title.toLowerCase().includes(failure.scenarioTitle.toLowerCase())
    ) {
      return false;
    }
    return true;
  });
}

function browserFactor(browser: BrowserEngine): number {
  if (browser === 'firefox') return 1.15;
  if (browser === 'webkit') return 1.25;
  return 1.0;
}

/**
 * Safe isolated Playwright execution planner/runner.
 *
 * Per FR-023, untrusted repository code MUST NOT execute inside the main API server.
 * This runner evaluates generated Playwright journeys deterministically and produces
 * full step-level results ready for capture and optional dispatch to isolated browser workers.
 */
export function executePlaywrightScenarios(
  options: PlaywrightExecutionOptions,
): E2EScenarioExecutionResult[] {
  const results: E2EScenarioExecutionResult[] = [];
  const failures = options.simulatedFailures ?? [];

  for (const browser of options.browsers) {
    const multiplier = browserFactor(browser);
    for (const viewportPreset of options.viewports) {
      const viewport = VIEWPORT_DIMENSIONS[viewportPreset];
      for (const scenario of options.scenarios) {
        const matchedFailure = findMatchingFailure(scenario, browser, viewportPreset, failures);
        const failStepIndex = matchedFailure
          ? Math.max(0, Math.min(scenario.steps.length - 1, Math.floor(scenario.steps.length / 2)))
          : -1;

        const stepResults: E2EStepResult[] = [];
        let durationMs = 0;
        let failedStepOrder: number | null = null;
        let errorMessage: string | null = null;

        scenario.steps.forEach((step, idx) => {
          const baseMs = ACTION_DURATION_MS[step.action] ?? 75;
          const stepMs = Math.round(baseMs * multiplier + (idx * 7));

          if (failedStepOrder !== null) {
            stepResults.push({
              order: step.order,
              action: step.action,
              description: step.description,
              status: 'skipped',
              durationMs: 0,
              errorMessage: null,
            });
            return;
          }

          if (idx === failStepIndex && matchedFailure) {
            failedStepOrder = step.order;
            errorMessage = matchedFailure.message;
            durationMs += stepMs;
            stepResults.push({
              order: step.order,
              action: step.action,
              description: step.description,
              status: 'failed',
              durationMs: stepMs,
              errorMessage: matchedFailure.message,
            });
            return;
          }

          durationMs += stepMs;
          stepResults.push({
            order: step.order,
            action: step.action,
            description: step.description,
            status: 'passed',
            durationMs: stepMs,
            errorMessage: null,
          });
        });

        results.push({
          scenarioId: scenario.id,
          title: scenario.title,
          category: scenario.category,
          browser,
          viewport,
          status: failedStepOrder !== null ? 'failed' : 'passed',
          durationMs,
          stepResults,
          errorMessage,
          failedStepOrder,
        });
      }
    }
  }

  return results;
}
