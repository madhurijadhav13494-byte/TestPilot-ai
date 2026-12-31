import type { HttpMethod } from '../discovery';

export const API_VALIDATION_CATEGORIES = [
  'method',
  'parameter',
  'header',
  'status',
  'schema',
  'auth',
  'invalid_input',
  'error_response',
] as const;

export type ApiValidationCategory = (typeof API_VALIDATION_CATEGORIES)[number];

export interface ApiObservation {
  method: HttpMethod;
  path: string;
  requestHeaders?: Record<string, string>;
  requestParams?: Record<string, string>;
  statusCode: number;
  responseHeaders?: Record<string, string>;
  responseBody?: unknown;
  durationMs: number;
  unauthenticatedStatusCode?: number;
  invalidInputStatusCode?: number;
  invalidInputBody?: unknown;
}

export interface ApiCheckResult {
  category: ApiValidationCategory;
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  message: string;
}

export interface EndpointValidationResult {
  method: HttpMethod;
  path: string;
  status: 'passed' | 'failed';
  expectedStatus: number;
  actualStatus: number;
  durationMs: number;
  checks: ApiCheckResult[];
  passedCount: number;
  failedCount: number;
}
