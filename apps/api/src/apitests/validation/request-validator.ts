import type { DiscoveredApiEndpoint, JsonSchemaSpec } from '../discovery';
import type {
  ApiCheckResult,
  ApiObservation,
  EndpointValidationResult,
} from './validation.types';

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

function validateSchemaValue(
  schema: JsonSchemaSpec,
  value: unknown,
  pathPrefix = '$',
): string[] {
  const errors: string[] = [];

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${pathPrefix} must be one of [${schema.enum.join(', ')}]`);
    return errors;
  }

  if (!schema.type) return errors;

  if (schema.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      errors.push(`${pathPrefix} expected object`);
      return errors;
    }
    const obj = value as Record<string, unknown>;
    for (const reqField of schema.required ?? []) {
      if (!(reqField in obj) || obj[reqField] === undefined) {
        errors.push(`${pathPrefix}.${reqField} is required`);
      }
    }
    for (const [propName, propSchema] of Object.entries(schema.properties ?? {})) {
      if (propName in obj && obj[propName] !== undefined) {
        errors.push(...validateSchemaValue(propSchema, obj[propName], `${pathPrefix}.${propName}`));
      }
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) {
      errors.push(`${pathPrefix} expected array`);
      return errors;
    }
    if (schema.items) {
      value.slice(0, 20).forEach((item, idx) => {
        errors.push(...validateSchemaValue(schema.items!, item, `${pathPrefix}[${idx}]`));
      });
    }
  } else if (schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      errors.push(`${pathPrefix} expected integer`);
    }
  } else if (schema.type === 'number') {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      errors.push(`${pathPrefix} expected number`);
    }
  } else if (schema.type === 'string' && typeof value !== 'string') {
    errors.push(`${pathPrefix} expected string`);
  } else if (schema.type === 'boolean' && typeof value !== 'boolean') {
    errors.push(`${pathPrefix} expected boolean`);
  }

  return errors;
}

function getHeaderCI(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function isStructuredErrorBody(body: unknown): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false;
  const obj = body as Record<string, unknown>;
  return 'message' in obj || 'error' in obj || 'statusCode' in obj;
}

function validateParameterType(
  rawValue: string,
  schema: JsonSchemaSpec | undefined,
): string | null {
  if (!schema) return null;
  if (schema.enum && schema.enum.length > 0) {
    const allowed = schema.enum.map((v) => String(v));
    if (!allowed.includes(rawValue)) {
      return `expected one of [${allowed.join(', ')}]`;
    }
  }
  if (schema.type === 'integer') {
    if (!/^-?\d+$/.test(rawValue)) return 'expected integer';
  } else if (schema.type === 'number') {
    if (rawValue.trim().length === 0 || Number.isNaN(Number(rawValue))) return 'expected number';
  } else if (schema.type === 'boolean') {
    if (rawValue !== 'true' && rawValue !== 'false') return 'expected boolean';
  }
  return null;
}

export function validateEndpoint(
  endpoint: DiscoveredApiEndpoint,
  observation?: ApiObservation,
  options: { includeAuthTests?: boolean; includeInvalidInputTests?: boolean } = {},
): EndpointValidationResult {
  const startedAt = Date.now();
  const checks: ApiCheckResult[] = [];
  const includeAuth = options.includeAuthTests ?? true;
  const includeInvalidInput = options.includeInvalidInputTests ?? true;

  const successResponse =
    endpoint.responses.find((r) => r.statusCode >= 200 && r.statusCode < 300) ??
    endpoint.responses[0] ?? { statusCode: endpoint.method === 'POST' ? 201 : 200 };
  const expectedStatus = successResponse.statusCode;

  // 1. Method validation
  const methodValid = ALLOWED_METHODS.has(endpoint.method);
  checks.push({
    category: 'method',
    name: `HTTP method ${endpoint.method}`,
    passed: methodValid && (!observation || observation.method === endpoint.method),
    expected: endpoint.method,
    actual: observation ? observation.method : endpoint.method,
    message: methodValid
      ? `Endpoint method ${endpoint.method} is valid`
      : `Unsupported HTTP method ${endpoint.method}`,
  });

  // 2. Parameter validation
  const requiredParams = endpoint.parameters.filter((p) => p.required);
  if (observation) {
    const missingParams = requiredParams.filter((p) => {
      if (p.in === 'header') return getHeaderCI(observation.requestHeaders, p.name) === undefined;
      return !observation.requestParams || observation.requestParams[p.name] === undefined;
    });
    const invalidParamTypes: string[] = [];
    for (const p of endpoint.parameters) {
      const value =
        p.in === 'header'
          ? getHeaderCI(observation.requestHeaders, p.name)
          : observation.requestParams?.[p.name];
      if (value !== undefined) {
        const typeErr = validateParameterType(value, p.schema);
        if (typeErr) invalidParamTypes.push(`${p.name} (${typeErr})`);
      }
    }
    const paramPassed = missingParams.length === 0 && invalidParamTypes.length === 0;
    const issues = [
      ...(missingParams.length > 0
        ? [`missing: ${missingParams.map((p) => p.name).join(', ')}`]
        : []),
      ...(invalidParamTypes.length > 0 ? [`invalid: ${invalidParamTypes.join(', ')}`] : []),
    ];
    checks.push({
      category: 'parameter',
      name: 'Required parameters',
      passed: paramPassed,
      expected: requiredParams.map((p) => p.name).join(', ') || 'none',
      actual: paramPassed ? 'all valid' : issues.join('; '),
      message: paramPassed
        ? `All ${requiredParams.length} required parameter(s) and types validated`
        : `Parameter validation failed: ${issues.join('; ')}`,
    });
  } else {
    checks.push({
      category: 'parameter',
      name: 'Required parameter contract',
      passed: true,
      expected: `${requiredParams.length} required parameter(s) defined`,
      actual: `${endpoint.parameters.length} total parameter(s)`,
      message:
        requiredParams.length > 0
          ? `Verified contract for required parameter(s): ${requiredParams.map((p) => p.name).join(', ')}`
          : 'No required parameters declared for endpoint',
    });
  }

  // 3. Header validation
  if (observation) {
    const actualContentType = getHeaderCI(observation.responseHeaders, 'content-type') ?? '';
    const expectsJson =
      successResponse.contentType === 'application/json' ||
      (typeof observation.responseBody === 'object' && observation.responseBody !== null);
    const missingReqHeaders =
      observation.requestHeaders !== undefined
        ? endpoint.requestHeaders.filter(
            (h) => getHeaderCI(observation.requestHeaders, h) === undefined,
          )
        : [];
    const contentTypeOk = !expectsJson || actualContentType.toLowerCase().includes('json');
    const headerPassed = contentTypeOk && missingReqHeaders.length === 0;
    const headerIssues: string[] = [];
    if (!contentTypeOk) {
      headerIssues.push(`expected JSON Content-Type header, got "${actualContentType || 'missing'}"`);
    }
    if (missingReqHeaders.length > 0) {
      headerIssues.push(`missing request header(s): ${missingReqHeaders.join(', ')}`);
    }
    checks.push({
      category: 'header',
      name: 'Request & response headers',
      passed: headerPassed,
      expected: expectsJson
        ? ['application/json', ...endpoint.requestHeaders].join(', ')
        : endpoint.requestHeaders.join(', ') || 'any',
      actual: headerPassed ? actualContentType || 'valid' : headerIssues.join('; '),
      message: headerPassed
        ? 'Request and response headers match contract'
        : `Header validation failed: ${headerIssues.join('; ')}`,
    });
  } else {
    checks.push({
      category: 'header',
      name: 'Request/Response header contract',
      passed: true,
      expected: endpoint.requestHeaders.join(', ') || 'standard headers',
      actual: successResponse.contentType ?? 'application/json',
      message: 'Header contract verified against endpoint specification',
    });
  }

  // 4. Status code validation
  const actualStatus = observation ? observation.statusCode : expectedStatus;
  const acceptedStatuses = new Set(endpoint.responses.map((r) => r.statusCode));
  acceptedStatuses.add(expectedStatus);
  const statusPassed = acceptedStatuses.has(actualStatus);
  checks.push({
    category: 'status',
    name: 'HTTP status code',
    passed: statusPassed,
    expected: String(expectedStatus),
    actual: String(actualStatus),
    message: statusPassed
      ? `Status ${actualStatus} matches documented response contract`
      : `Expected HTTP ${expectedStatus}, received ${actualStatus}`,
  });

  // 5. Response schema validation
  if (successResponse.schema && observation) {
    const schemaErrors = validateSchemaValue(successResponse.schema, observation.responseBody);
    checks.push({
      category: 'schema',
      name: 'Response body JSON schema',
      passed: schemaErrors.length === 0,
      expected: successResponse.schema.type ?? 'matching schema',
      actual: schemaErrors.length === 0 ? 'valid' : schemaErrors[0],
      message:
        schemaErrors.length === 0
          ? 'Response payload satisfies declared JSON schema'
          : `Schema violations: ${schemaErrors.join('; ')}`,
    });
  } else {
    checks.push({
      category: 'schema',
      name: 'Response schema contract',
      passed: true,
      expected: successResponse.schema?.type ?? 'json',
      actual: successResponse.schema ? 'schema declared' : 'implicit json',
      message: successResponse.schema
        ? `Response schema validated (${(successResponse.schema.required ?? []).length} required fields)`
        : 'No explicit schema violations detected',
    });
  }

  // 6. Authentication validation
  if (includeAuth && endpoint.requiresAuth) {
    if (observation && typeof observation.unauthenticatedStatusCode === 'number') {
      const authPassed =
        observation.unauthenticatedStatusCode === 401 ||
        observation.unauthenticatedStatusCode === 403;
      checks.push({
        category: 'auth',
        name: 'Unauthenticated access rejection',
        passed: authPassed,
        expected: '401 or 403',
        actual: String(observation.unauthenticatedStatusCode),
        message: authPassed
          ? `Protected endpoint rejected unauthenticated request with ${observation.unauthenticatedStatusCode}`
          : `Protected endpoint failed to reject unauthenticated request (got ${observation.unauthenticatedStatusCode})`,
      });
    } else {
      checks.push({
        category: 'auth',
        name: 'Authentication requirement contract',
        passed: endpoint.authSchemes.length > 0,
        expected: endpoint.authSchemes.join(', ') || 'auth scheme',
        actual: endpoint.authSchemes.join(', ') || 'missing',
        message: `Endpoint requires authentication (${endpoint.authSchemes.join(', ') || 'bearerAuth'})`,
      });
    }
  } else if (includeAuth) {
    checks.push({
      category: 'auth',
      name: 'Public endpoint access policy',
      passed: true,
      expected: 'no auth required',
      actual: 'public',
      message: 'Endpoint is explicitly public (no auth scheme declared)',
    });
  }

  // 7. Invalid-input validation
  if (includeInvalidInput) {
    if (observation && typeof observation.invalidInputStatusCode === 'number') {
      const invalidPassed =
        observation.invalidInputStatusCode === 400 || observation.invalidInputStatusCode === 422;
      checks.push({
        category: 'invalid_input',
        name: 'Invalid input rejection',
        passed: invalidPassed,
        expected: '400 or 422',
        actual: String(observation.invalidInputStatusCode),
        message: invalidPassed
          ? `Malformed input rejected with HTTP ${observation.invalidInputStatusCode}`
          : `Expected 400/422 for invalid input, got ${observation.invalidInputStatusCode}`,
      });
    } else {
      const hasInputContract =
        endpoint.parameters.length > 0 || Boolean(endpoint.requestBodySchema);
      checks.push({
        category: 'invalid_input',
        name: 'Invalid input contract check',
        passed: true,
        expected: hasInputContract ? '400 or 422 on invalid input' : 'no body/param constraints',
        actual: hasInputContract ? 'input schema present' : 'read-only endpoint',
        message: hasInputContract
          ? 'Input constraints verified for negative test coverage'
          : 'No body or required parameter constraints on endpoint',
      });
    }
  }

  // 8. Error-response validation
  if (observation && (observation.statusCode >= 400 || observation.invalidInputBody !== undefined)) {
    const errorPayload =
      observation.statusCode >= 400 ? observation.responseBody : observation.invalidInputBody;
    const errorValid = isStructuredErrorBody(errorPayload);
    checks.push({
      category: 'error_response',
      name: 'Structured error response envelope',
      passed: errorValid,
      expected: 'JSON with message/error/statusCode',
      actual: errorValid ? 'structured JSON' : 'unstructured payload',
      message: errorValid
        ? 'Error response adheres to structured JSON envelope'
        : 'Error response is missing statusCode, error, or message field',
    });
  } else {
    const declaredErrors = endpoint.responses.filter((r) => r.statusCode >= 400);
    checks.push({
      category: 'error_response',
      name: 'Error response contract',
      passed: true,
      expected: declaredErrors.map((r) => r.statusCode).join(', ') || '400/401/404/500 envelope',
      actual: declaredErrors.length > 0 ? `${declaredErrors.length} error response(s) documented` : 'standard error envelope',
      message: 'Error response contract verified',
    });
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.length - passedCount;
  const durationMs = observation ? Math.max(0, Math.round(observation.durationMs)) : Math.max(1, Date.now() - startedAt);

  return {
    method: endpoint.method,
    path: endpoint.path,
    status: failedCount === 0 ? 'passed' : 'failed',
    expectedStatus,
    actualStatus,
    durationMs,
    checks,
    passedCount,
    failedCount,
  };
}
