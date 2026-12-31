export const BROWSER_ENGINES = ['chromium', 'firefox', 'webkit'] as const;
export type BrowserEngine = (typeof BROWSER_ENGINES)[number];

export const VIEWPORT_PRESETS = ['desktop', 'tablet', 'mobile'] as const;
export type ViewportPreset = (typeof VIEWPORT_PRESETS)[number];

export interface ViewportDimension {
  preset: ViewportPreset;
  width: number;
  height: number;
}

export const VIEWPORT_DIMENSIONS: Record<ViewportPreset, ViewportDimension> = {
  desktop: { preset: 'desktop', width: 1440, height: 900 },
  tablet: { preset: 'tablet', width: 768, height: 1024 },
  mobile: { preset: 'mobile', width: 390, height: 844 },
};

export const SCENARIO_CATEGORIES = [
  'navigation',
  'form',
  'auth',
  'button',
  'user_journey',
] as const;
export type ScenarioCategory = (typeof SCENARIO_CATEGORIES)[number];

export type ScenarioStepAction =
  | 'goto'
  | 'click'
  | 'fill'
  | 'select'
  | 'submit'
  | 'login'
  | 'logout'
  | 'assert_visible'
  | 'assert_url'
  | 'assert_text'
  | 'wait_for_network';

export interface E2EScenarioStep {
  order: number;
  action: ScenarioStepAction;
  description: string;
  target: string;
  value?: string;
  expected?: string;
}

export interface E2EScenario {
  id: string;
  title: string;
  category: ScenarioCategory;
  route: string;
  source: 'route' | 'user_story' | 'acceptance_criteria' | 'behavior';
  description: string;
  priority: 'critical' | 'high' | 'medium';
  steps: E2EScenarioStep[];
  assertions: string[];
  playwrightCode: string;
}

export interface E2EStepResult {
  order: number;
  action: ScenarioStepAction;
  description: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  errorMessage: string | null;
}

export interface E2EScenarioExecutionResult {
  scenarioId: string;
  title: string;
  category: ScenarioCategory;
  browser: BrowserEngine;
  viewport: ViewportDimension;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  stepResults: E2EStepResult[];
  errorMessage: string | null;
  failedStepOrder: number | null;
}

export interface E2EScreenshotArtifact {
  id: string;
  scenarioId: string;
  browser: BrowserEngine;
  viewport: ViewportPreset;
  width: number;
  height: number;
  label: string;
  mimeType: string;
  storageKey: string;
  capturedAt: string;
  fullPage: boolean;
}

export interface E2EConsoleErrorArtifact {
  scenarioId: string;
  browser: BrowserEngine;
  viewport: ViewportPreset;
  level: 'error' | 'warning';
  message: string;
  sourceUrl: string | null;
  lineNumber: number | null;
  timestamp: string;
}

export interface E2EFailedRequestArtifact {
  scenarioId: string;
  browser: BrowserEngine;
  viewport: ViewportPreset;
  method: string;
  url: string;
  statusCode: number;
  failureText: string;
  durationMs: number;
  timestamp: string;
}

export interface E2ETraceEvent {
  scenarioId: string;
  browser: BrowserEngine;
  viewport: ViewportPreset;
  eventType: 'action' | 'navigation' | 'assertion' | 'network' | 'console' | 'screenshot';
  name: string;
  timestampMs: number;
  durationMs: number;
  status: 'ok' | 'error';
  detail?: string;
}

export interface E2ETraceArtifact {
  scenarioId: string;
  browser: BrowserEngine;
  viewport: ViewportPreset;
  storageKey: string;
  durationMs: number;
  events: E2ETraceEvent[];
}

export interface E2ECaptureArtifacts {
  screenshots: E2EScreenshotArtifact[];
  failureScreenshots: E2EScreenshotArtifact[];
  consoleErrors: E2EConsoleErrorArtifact[];
  failedRequests: E2EFailedRequestArtifact[];
  traces: E2ETraceArtifact[];
  failureTraces: E2ETraceArtifact[];
  browserMatrix: Array<{
    browser: BrowserEngine;
    total: number;
    passed: number;
    failed: number;
    durationMs: number;
    status: 'passed' | 'failed';
  }>;
  responsiveMatrix: Array<{
    viewport: ViewportPreset;
    width: number;
    height: number;
    total: number;
    passed: number;
    failed: number;
    status: 'passed' | 'failed';
    layoutValidated: boolean;
    horizontalOverflow: boolean;
  }>;
}

export interface E2ERunSummary {
  scenariosTotal: number;
  executionsTotal: number;
  passed: number;
  failed: number;
  skipped: number;
  passRatePercent: number;
  totalDurationMs: number;
  screenshotCount: number;
  failureScreenshotCount: number;
  consoleErrorCount: number;
  failedRequestCount: number;
  traceCount: number;
  failureTraceCount: number;
  coveredCategories: ScenarioCategory[];
  missingCategories: ScenarioCategory[];
}

export interface E2ESimulatedFailure {
  scenarioTitle?: string;
  category?: ScenarioCategory;
  browser?: BrowserEngine;
  viewport?: ViewportPreset;
  message: string;
  consoleError?: string;
  failedRequest?: {
    method?: string;
    url: string;
    statusCode: number;
    failureText?: string;
  };
}

export interface E2EBehaviorObservation {
  name: string;
  route: string;
  action?: string;
  outcome: string;
}

export interface E2ERunInputs {
  routes: string[];
  userStories: string[];
  acceptanceCriteria: string[];
  behaviors: E2EBehaviorObservation[];
  baseUrl?: string | null;
}

export type E2ERunStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface E2ERunResponse {
  id: string;
  runId: string;
  organizationId: string;
  repositoryId: string;
  triggeredBy: string | null;
  baseUrl: string | null;
  status: E2ERunStatus;
  browsers: BrowserEngine[];
  viewports: ViewportPreset[];
  inputs: E2ERunInputs;
  scenarios: E2EScenario[];
  results: E2EScenarioExecutionResult[];
  artifacts: E2ECaptureArtifacts;
  summary: E2ERunSummary;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface E2ERunListResponse {
  repositoryId: string;
  runs: E2ERunResponse[];
}

export interface E2ERunArtifactsResponse {
  runId: string;
  repositoryId: string;
  status: E2ERunStatus;
  artifacts: E2ECaptureArtifacts;
  summary: Pick<
    E2ERunSummary,
    | 'screenshotCount'
    | 'failureScreenshotCount'
    | 'consoleErrorCount'
    | 'failedRequestCount'
    | 'traceCount'
    | 'failureTraceCount'
  >;
}
