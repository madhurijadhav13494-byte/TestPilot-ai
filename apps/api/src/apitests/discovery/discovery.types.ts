export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface ApiParameterSpec {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required: boolean;
  schema?: JsonSchemaSpec;
  description?: string;
}

export interface JsonSchemaSpec {
  type?: string;
  required?: string[];
  properties?: Record<string, JsonSchemaSpec>;
  items?: JsonSchemaSpec;
  enum?: unknown[];
}

export interface ApiResponseSpec {
  statusCode: number;
  description?: string;
  contentType?: string;
  schema?: JsonSchemaSpec;
}

export interface DiscoveredApiEndpoint {
  method: HttpMethod;
  path: string;
  operationId?: string;
  summary?: string;
  source: 'openapi' | 'source' | 'analysis' | 'manual';
  parameters: ApiParameterSpec[];
  requestHeaders: string[];
  requestBodySchema?: JsonSchemaSpec;
  responses: ApiResponseSpec[];
  requiresAuth: boolean;
  authSchemes: string[];
  tags: string[];
}

export interface OpenApiImportResult {
  specVersion: string;
  title: string;
  baseUrl: string | null;
  securitySchemes: string[];
  endpoints: DiscoveredApiEndpoint[];
}
