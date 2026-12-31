import { z } from 'zod';

const httpMethodEnum = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

const manualEndpointSchema = z.object({
  method: httpMethodEnum,
  path: z.string().trim().min(1).max(512),
  summary: z.string().trim().max(512).optional(),
  requiresAuth: z.boolean().default(false),
  authSchemes: z.array(z.string().trim().min(1).max(128)).default([]),
  expectedStatus: z.coerce.number().int().min(100).max(599).optional(),
});

const sourceFileSchema = z.object({
  path: z.string().trim().min(1).max(512),
  content: z.string().max(250_000),
});

const observationSchema = z.object({
  method: httpMethodEnum,
  path: z.string().trim().min(1).max(512),
  requestHeaders: z.record(z.string(), z.string()).optional(),
  requestParams: z.record(z.string(), z.string()).optional(),
  statusCode: z.coerce.number().int().min(100).max(599),
  responseHeaders: z.record(z.string(), z.string()).optional(),
  responseBody: z.unknown().optional(),
  durationMs: z.coerce.number().min(0).max(300_000),
  unauthenticatedStatusCode: z.coerce.number().int().min(100).max(599).optional(),
  invalidInputStatusCode: z.coerce.number().int().min(100).max(599).optional(),
  invalidInputBody: z.unknown().optional(),
});

const protocolEnum = z.enum(['rest', 'graphql']).default('rest');

export const discoverEndpointsSchema = z.object({
  protocol: protocolEnum,
  baseUrl: z.string().trim().url('baseUrl must be a valid URL').max(512).optional(),
  openApiSpec: z.union([z.string().max(1_000_000), z.record(z.string(), z.unknown())]).optional(),
  sourceFiles: z.array(sourceFileSchema).max(200).default([]),
  endpoints: z.array(manualEndpointSchema).max(200).default([]),
});

export const createApiTestRunSchema = z.object({
  protocol: protocolEnum,
  baseUrl: z.string().trim().url('baseUrl must be a valid URL').max(512).optional(),
  openApiSpec: z.union([z.string().max(1_000_000), z.record(z.string(), z.unknown())]).optional(),
  sourceFiles: z.array(sourceFileSchema).max(200).default([]),
  endpoints: z.array(manualEndpointSchema).max(200).default([]),
  observations: z.array(observationSchema).max(200).default([]),
  slaThresholdMs: z.coerce.number().int().min(1).max(60_000).default(500),
  includeAuthTests: z.boolean().default(true),
  includeInvalidInputTests: z.boolean().default(true),
});

export type DiscoverEndpointsInput = z.infer<typeof discoverEndpointsSchema>;
export type CreateApiTestRunInput = z.infer<typeof createApiTestRunSchema>;
