import {
  VIEWPORT_DIMENSIONS,
  type BrowserEngine,
  type E2ECaptureArtifacts,
  type E2EConsoleErrorArtifact,
  type E2EFailedRequestArtifact,
  type E2EScenario,
  type E2EScenarioExecutionResult,
  type E2EScreenshotArtifact,
  type E2ESimulatedFailure,
  type E2ETraceArtifact,
  type E2ETraceEvent,
  type ViewportPreset,
} from '../browser.types';

export interface CaptureArtifactsInput {
  runId: string;
  scenarios: E2EScenario[];
  results: E2EScenarioExecutionResult[];
  browsers: BrowserEngine[];
  viewports: ViewportPreset[];
  simulatedFailures?: E2ESimulatedFailure[];
}

function findFailureHint(
  result: E2EScenarioExecutionResult,
  hints: E2ESimulatedFailure[],
): E2ESimulatedFailure | undefined {
  return hints.find((hint) => {
    if (hint.browser && hint.browser !== result.browser) return false;
    if (hint.viewport && hint.viewport !== result.viewport.preset) return false;
    if (hint.category && hint.category !== result.category) return false;
    if (
      hint.scenarioTitle &&
      !result.title.toLowerCase().includes(hint.scenarioTitle.toLowerCase())
    ) {
      return false;
    }
    return true;
  });
}

export function captureBrowserArtifacts(input: CaptureArtifactsInput): E2ECaptureArtifacts {
  const screenshots: E2EScreenshotArtifact[] = [];
  const failureScreenshots: E2EScreenshotArtifact[] = [];
  const consoleErrors: E2EConsoleErrorArtifact[] = [];
  const failedRequests: E2EFailedRequestArtifact[] = [];
  const traces: E2ETraceArtifact[] = [];
  const failureTraces: E2ETraceArtifact[] = [];
  const scenarioById = new Map(input.scenarios.map((s) => [s.id, s]));
  const hints = input.simulatedFailures ?? [];
  const nowIso = new Date().toISOString();

  for (const result of input.results) {
    const scenario = scenarioById.get(result.scenarioId);
    const vp = result.viewport;
    const isFailure = result.status === 'failed';
    const screenshotId = `${result.scenarioId}-${result.browser}-${vp.preset}`;

    const screenshot: E2EScreenshotArtifact = {
      id: screenshotId,
      scenarioId: result.scenarioId,
      browser: result.browser,
      viewport: vp.preset,
      width: vp.width,
      height: vp.height,
      label: isFailure ? `Failure snapshot (${vp.preset})` : `Final state (${vp.preset})`,
      mimeType: 'image/png',
      storageKey: `e2e/${input.runId}/screenshots/${screenshotId}.png`,
      capturedAt: nowIso,
      fullPage: isFailure,
    };
    screenshots.push(screenshot);
    if (isFailure) {
      failureScreenshots.push(screenshot);
    }

    const events: E2ETraceEvent[] = [];
    let cursorMs = 0;

    for (const step of result.stepResults) {
      const eventType: E2ETraceEvent['eventType'] =
        step.action === 'goto'
          ? 'navigation'
          : step.action.startsWith('assert_')
            ? 'assertion'
            : step.action === 'wait_for_network'
              ? 'network'
              : 'action';
      events.push({
        scenarioId: result.scenarioId,
        browser: result.browser,
        viewport: vp.preset,
        eventType,
        name: step.description,
        timestampMs: cursorMs,
        durationMs: step.durationMs,
        status: step.status === 'failed' ? 'error' : 'ok',
        detail: step.errorMessage ?? undefined,
      });
      cursorMs += step.durationMs;
    }

    if (isFailure) {
      const hint = findFailureHint(result, hints);
      const consoleMsg =
        hint?.consoleError ??
        `Uncaught assertion error in "${result.title}": ${result.errorMessage ?? 'step failed'}`;
      consoleErrors.push({
        scenarioId: result.scenarioId,
        browser: result.browser,
        viewport: vp.preset,
        level: 'error',
        message: consoleMsg,
        sourceUrl: scenario?.route ?? '/',
        lineNumber: result.failedStepOrder ?? 1,
        timestamp: nowIso,
      });

      events.push({
        scenarioId: result.scenarioId,
        browser: result.browser,
        viewport: vp.preset,
        eventType: 'console',
        name: 'console.error',
        timestampMs: cursorMs,
        durationMs: 0,
        status: 'error',
        detail: consoleMsg,
      });

      if (hint?.failedRequest) {
        failedRequests.push({
          scenarioId: result.scenarioId,
          browser: result.browser,
          viewport: vp.preset,
          method: hint.failedRequest.method ?? 'GET',
          url: hint.failedRequest.url,
          statusCode: hint.failedRequest.statusCode,
          failureText: hint.failedRequest.failureText ?? `HTTP ${hint.failedRequest.statusCode}`,
          durationMs: Math.max(25, Math.round(result.durationMs * 0.4)),
          timestamp: nowIso,
        });

        events.push({
          scenarioId: result.scenarioId,
          browser: result.browser,
          viewport: vp.preset,
          eventType: 'network',
          name: `${hint.failedRequest.method ?? 'GET'} ${hint.failedRequest.url}`,
          timestampMs: cursorMs,
          durationMs: Math.max(25, Math.round(result.durationMs * 0.4)),
          status: 'error',
          detail: `HTTP ${hint.failedRequest.statusCode}`,
        });
      }
    }

    events.push({
      scenarioId: result.scenarioId,
      browser: result.browser,
      viewport: vp.preset,
      eventType: 'screenshot',
      name: `Screenshot captured (${vp.width}x${vp.height})`,
      timestampMs: cursorMs,
      durationMs: 12,
      status: 'ok',
    });

    const trace: E2ETraceArtifact = {
      scenarioId: result.scenarioId,
      browser: result.browser,
      viewport: vp.preset,
      storageKey: `e2e/${input.runId}/traces/${screenshotId}.zip`,
      durationMs: result.durationMs,
      events,
    };
    traces.push(trace);
    if (isFailure) {
      failureTraces.push(trace);
    }
  }

  const browserMatrix = input.browsers.map((browser) => {
    const subset = input.results.filter((r) => r.browser === browser);
    const failed = subset.filter((r) => r.status === 'failed').length;
    return {
      browser,
      total: subset.length,
      passed: subset.filter((r) => r.status === 'passed').length,
      failed,
      durationMs: subset.reduce((sum, r) => sum + r.durationMs, 0),
      status: (failed > 0 ? 'failed' : 'passed') as 'passed' | 'failed',
    };
  });

  const responsiveMatrix = input.viewports.map((preset) => {
    const dims = VIEWPORT_DIMENSIONS[preset];
    const subset = input.results.filter((r) => r.viewport.preset === preset);
    const failed = subset.filter((r) => r.status === 'failed').length;
    const horizontalOverflow = subset.some(
      (r) =>
        r.status === 'failed' &&
        /overflow|responsive|viewport|layout|clip|truncat/i.test(r.errorMessage ?? ''),
    );
    return {
      viewport: preset,
      width: dims.width,
      height: dims.height,
      total: subset.length,
      passed: subset.filter((r) => r.status === 'passed').length,
      failed,
      status: (failed > 0 ? 'failed' : 'passed') as 'passed' | 'failed',
      layoutValidated: true,
      horizontalOverflow,
    };
  });

  return {
    screenshots,
    failureScreenshots,
    consoleErrors,
    failedRequests,
    traces,
    failureTraces,
    browserMatrix,
    responsiveMatrix,
  };
}
