export interface EndpointBehaviorSnapshot {
  method: string;
  path: string;
  statusCode: number;
  responseFields?: string[];
  avgLatencyMs?: number;
}

export interface TestOutcomeSnapshot {
  name: string;
  status: 'passed' | 'failed' | 'skipped' | 'error';
  durationMs?: number;
  errorSignature?: string | null;
}

export interface BehaviorSnapshot {
  label?: string;
  endpoints?: EndpointBehaviorSnapshot[];
  testOutcomes?: TestOutcomeSnapshot[];
  errorSignatures?: string[];
}

export type BehaviorChangeType =
  | 'status_code_changed'
  | 'endpoint_removed'
  | 'response_field_removed'
  | 'test_regression'
  | 'latency_regression'
  | 'new_error_signature';

export type BehaviorSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface BehaviorChangeFinding {
  id: string;
  type: BehaviorChangeType;
  severity: BehaviorSeverity;
  target: string;
  summary: string;
  baselineValue: string;
  currentValue: string;
}

export interface RegressionScenarioRecommendation {
  id: string;
  title: string;
  category: 'api' | 'regression' | 'boundary' | 'negative' | 'error-handling' | 'performance';
  priority: BehaviorSeverity;
  target: string;
  rationale: string;
  suggestedAssertions: string[];
}

export interface BehaviorRecommendationsReport {
  hasUnexpectedChanges: boolean;
  findingsCount: number;
  recommendationsCount: number;
  findings: BehaviorChangeFinding[];
  recommendations: RegressionScenarioRecommendation[];
  summary: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
}
