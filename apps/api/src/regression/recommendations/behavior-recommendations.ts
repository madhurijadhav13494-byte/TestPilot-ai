import type {
  BehaviorChangeFinding,
  BehaviorRecommendationsReport,
  BehaviorSeverity,
  BehaviorSnapshot,
  RegressionScenarioRecommendation,
} from './recommendations.types';

export interface BehaviorDetectionOptions {
  latencyRegressionRatio?: number;
  minLatencyDeltaMs?: number;
  changedFiles?: string[];
}

function endpointKey(method: string, path: string): string {
  return `${method.trim().toUpperCase()} ${path.trim()}`;
}

export function detectUnexpectedBehaviorChanges(
  baseline: BehaviorSnapshot,
  current: BehaviorSnapshot,
  options: BehaviorDetectionOptions = {},
): BehaviorRecommendationsReport {
  const latencyRatio = options.latencyRegressionRatio ?? 0.3;
  const minLatencyDeltaMs = options.minLatencyDeltaMs ?? 50;

  const findings: BehaviorChangeFinding[] = [];
  const recommendations: RegressionScenarioRecommendation[] = [];
  let findingSeq = 0;
  let recSeq = 0;

  const addFinding = (item: Omit<BehaviorChangeFinding, 'id'>) => {
    findings.push({ id: `finding-${++findingSeq}`, ...item });
  };

  const addRecommendation = (item: Omit<RegressionScenarioRecommendation, 'id'>) => {
    recommendations.push({ id: `rec-${++recSeq}`, ...item });
  };

  // 1. Compare API endpoint contracts & latencies
  const baselineEndpoints = new Map(
    (baseline.endpoints ?? []).map((ep) => [endpointKey(ep.method, ep.path), ep]),
  );
  const currentEndpoints = new Map(
    (current.endpoints ?? []).map((ep) => [endpointKey(ep.method, ep.path), ep]),
  );

  for (const [key, baseEp] of baselineEndpoints.entries()) {
    const currEp = currentEndpoints.get(key);
    if (!currEp) {
      addFinding({
        type: 'endpoint_removed',
        severity: 'critical',
        target: key,
        summary: `Endpoint ${key} existed in baseline but is missing in current snapshot.`,
        baselineValue: `HTTP ${baseEp.statusCode}`,
        currentValue: 'missing',
      });
      addRecommendation({
        title: `Verify deprecation or removal contract for ${key}`,
        category: 'api',
        priority: 'critical',
        target: key,
        rationale: 'Previously active API endpoint disappeared unexpectedly.',
        suggestedAssertions: [
          'Confirm clients receive documented 404/410 or migration redirect',
          'Verify OpenAPI spec matches active route registrations',
        ],
      });
      continue;
    }

    if (baseEp.statusCode !== currEp.statusCode) {
      const severity: BehaviorSeverity =
        currEp.statusCode >= 500 || (baseEp.statusCode < 400 && currEp.statusCode >= 400)
          ? 'critical'
          : 'high';
      addFinding({
        type: 'status_code_changed',
        severity,
        target: key,
        summary: `HTTP status code for ${key} shifted from ${baseEp.statusCode} to ${currEp.statusCode}.`,
        baselineValue: String(baseEp.statusCode),
        currentValue: String(currEp.statusCode),
      });
      addRecommendation({
        title: `Add status-code regression test for ${key}`,
        category: 'api',
        priority: severity,
        target: key,
        rationale: `Unexpected HTTP status transition (${baseEp.statusCode} -> ${currEp.statusCode}).`,
        suggestedAssertions: [
          `Assert documented success status (${baseEp.statusCode}) for valid request`,
          'Verify structured error envelope on 4xx/5xx paths',
        ],
      });
    }

    const baseFields = new Set(baseEp.responseFields ?? []);
    const currFields = new Set(currEp.responseFields ?? []);
    const removedFields = Array.from(baseFields).filter((f) => !currFields.has(f));
    if (removedFields.length > 0) {
      addFinding({
        type: 'response_field_removed',
        severity: 'high',
        target: key,
        summary: `Response payload for ${key} dropped field(s): ${removedFields.join(', ')}.`,
        baselineValue: Array.from(baseFields).join(', '),
        currentValue: Array.from(currFields).join(', '),
      });
      addRecommendation({
        title: `Validate response schema fields for ${key}`,
        category: 'api',
        priority: 'high',
        target: key,
        rationale: `Breaking response contract change removed: ${removedFields.join(', ')}.`,
        suggestedAssertions: removedFields.map(
          (field) => `Assert response body contains field "${field}" with expected type`,
        ),
      });
    }

    if (
      typeof baseEp.avgLatencyMs === 'number' &&
      typeof currEp.avgLatencyMs === 'number' &&
      baseEp.avgLatencyMs > 0
    ) {
      const delta = currEp.avgLatencyMs - baseEp.avgLatencyMs;
      if (delta >= minLatencyDeltaMs && delta / baseEp.avgLatencyMs >= latencyRatio) {
        addFinding({
          type: 'latency_regression',
          severity: delta > 250 ? 'high' : 'medium',
          target: key,
          summary: `Average latency for ${key} increased from ${baseEp.avgLatencyMs}ms to ${currEp.avgLatencyMs}ms (+${delta}ms).`,
          baselineValue: `${baseEp.avgLatencyMs}ms`,
          currentValue: `${currEp.avgLatencyMs}ms`,
        });
        addRecommendation({
          title: `Add latency budget check for ${key}`,
          category: 'performance',
          priority: delta > 250 ? 'high' : 'medium',
          target: key,
          rationale: `Response time regressed by ${Math.round((delta / baseEp.avgLatencyMs) * 100)}%.`,
          suggestedAssertions: [
            `Assert p95 response time stays below ${Math.round(baseEp.avgLatencyMs * (1 + latencyRatio))}ms`,
            'Profile database queries and downstream calls on this route',
          ],
        });
      }
    }
  }

  // 2. Compare test outcomes
  const baselineTests = new Map((baseline.testOutcomes ?? []).map((t) => [t.name, t]));
  for (const currTest of current.testOutcomes ?? []) {
    const prev = baselineTests.get(currTest.name);
    if (prev && prev.status === 'passed' && (currTest.status === 'failed' || currTest.status === 'error')) {
      addFinding({
        type: 'test_regression',
        severity: 'high',
        target: currTest.name,
        summary: `Test "${currTest.name}" regressed from passed to ${currTest.status}.`,
        baselineValue: 'passed',
        currentValue: currTest.status,
      });
      addRecommendation({
        title: `Expand boundary & negative cases around "${currTest.name}"`,
        category: 'regression',
        priority: 'high',
        target: currTest.name,
        rationale: 'Previously passing test started failing after recent change.',
        suggestedAssertions: [
          'Verify failure is an application defect rather than an outdated assertion oracle',
          'Add negative/edge-case test covering the failing input branch',
        ],
      });
    }
  }

  // 3. Detect new error signatures
  const baselineErrors = new Set(baseline.errorSignatures ?? []);
  for (const sig of current.errorSignatures ?? []) {
    if (!baselineErrors.has(sig)) {
      addFinding({
        type: 'new_error_signature',
        severity: 'medium',
        target: sig,
        summary: `New error signature observed: ${sig}`,
        baselineValue: 'absent',
        currentValue: sig,
      });
      addRecommendation({
        title: `Add error-handling scenario for "${sig}"`,
        category: 'error-handling',
        priority: 'medium',
        target: sig,
        rationale: 'Previously unseen runtime exception appeared in execution logs.',
        suggestedAssertions: [
          `Trigger condition producing "${sig}" and assert graceful error handling`,
          'Ensure no secrets or raw stack traces leak in HTTP error payloads',
        ],
      });
    }
  }

  // 4. Domain-aware proactive recommendations for changed files
  const changedText = (options.changedFiles ?? []).join(' ').toLowerCase();
  if (changedText.includes('auth') || changedText.includes('password') || changedText.includes('jwt')) {
    addRecommendation({
      title: 'Verify auth token expiry, revocation, and RBAC permission boundaries',
      category: 'negative',
      priority: 'high',
      target: 'auth',
      rationale: 'Authentication/authorization changes carry elevated security regression risk.',
      suggestedAssertions: [
        'Expired or tampered JWT returns 401',
        'Cross-tenant resource access returns 403 or 404',
        'Invalid password attempts fail safely without leaking account existence',
      ],
    });
  }

  const summary = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    high: findings.filter((f) => f.severity === 'high').length,
    medium: findings.filter((f) => f.severity === 'medium').length,
    low: findings.filter((f) => f.severity === 'low').length,
  };

  return {
    hasUnexpectedChanges: findings.length > 0,
    findingsCount: findings.length,
    recommendationsCount: recommendations.length,
    findings,
    recommendations,
    summary,
  };
}
