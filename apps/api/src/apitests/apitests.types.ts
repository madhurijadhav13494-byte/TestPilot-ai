import type { DiscoveredApiEndpoint } from './discovery';
import type { ApiTestReport } from './report';
import type { EndpointValidationResult } from './validation';

export type ApiTestRunSourceType = 'openapi' | 'discovery' | 'analysis' | 'manual' | 'mixed';
export type ApiTestRunStatus = 'queued' | 'running' | 'completed' | 'failed';
export type ApiProtocol = 'rest' | 'graphql';

export interface ApiProtocolCapability {
  protocol: ApiProtocol;
  status: 'implemented' | 'future_enhancement';
  supported: boolean;
  message: string;
  features: string[];
}

export interface ApiTestingCapabilitiesResponse {
  protocols: {
    rest: ApiProtocolCapability;
    graphql: ApiProtocolCapability;
  };
  validationCategories: string[];
}

export const API_TESTING_CAPABILITIES: ApiTestingCapabilitiesResponse = {
  protocols: {
    rest: {
      protocol: 'rest',
      status: 'implemented',
      supported: true,
      message: 'REST API endpoint discovery, OpenAPI import, contract validation, and response-time reporting are implemented.',
      features: [
        'endpoint_discovery',
        'openapi_import',
        'method_validation',
        'parameter_validation',
        'header_validation',
        'status_validation',
        'schema_validation',
        'auth_validation',
        'invalid_input_validation',
        'error_response_validation',
        'response_time_metrics',
        'api_test_report',
      ],
    },
    graphql: {
      protocol: 'graphql',
      status: 'future_enhancement',
      supported: false,
      message: 'GraphQL API testing is marked as a future enhancement and is not implemented.',
      features: [],
    },
  },
  validationCategories: [
    'method',
    'parameter',
    'header',
    'status',
    'schema',
    'auth',
    'invalid_input',
    'error_response',
  ],
};

export interface DiscoverEndpointsResponse {
  repositoryId: string;
  sourceType: ApiTestRunSourceType;
  protocol: 'rest';
  title: string | null;
  baseUrl: string | null;
  securitySchemes: string[];
  endpoints: DiscoveredApiEndpoint[];
  total: number;
  roadmap: {
    graphql: ApiProtocolCapability;
  };
}

export interface ApiTestRunSummary {
  endpointsTotal: number;
  endpointsPassed: number;
  endpointsFailed: number;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  passRatePercent: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  slaBreaches: number;
}

export interface ApiTestRunResponse {
  id: string;
  runId: string;
  organizationId: string;
  repositoryId: string;
  analysisId: string | null;
  executionId: string | null;
  triggeredBy: string | null;
  sourceType: ApiTestRunSourceType;
  protocol: 'rest';
  baseUrl: string | null;
  status: ApiTestRunStatus;
  slaThresholdMs: number;
  endpoints: DiscoveredApiEndpoint[];
  results: EndpointValidationResult[];
  report: ApiTestReport;
  summary: ApiTestRunSummary;
  roadmap: {
    graphql: ApiProtocolCapability;
  };
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiTestRunListResponse {
  repositoryId: string;
  runs: ApiTestRunResponse[];
}
