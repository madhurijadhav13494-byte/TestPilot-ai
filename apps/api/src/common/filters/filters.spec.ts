import {
  ArgumentsHost,
  BadRequestException,
  ConflictException,
  HttpStatus,
  NotImplementedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { z } from 'zod';
import type { EnvConfig } from '../config/env.schema';
import type { RequestWithContext, StructuredLoggerService } from '../logging';
import type { MetricsService } from '../monitoring';
import { GlobalExceptionFilter } from './all-exceptions.filter';
import { AppValidationPipe, ZodValidationPipe } from './validation.pipe';

function createHost(reqOverrides: Partial<RequestWithContext> = {}) {
  let sentStatus = 0;
  let sentBody: unknown;
  const headers: Record<string, string> = {};

  const req = {
    method: 'POST',
    originalUrl: '/api/v1/auth/register?source=web',
    headers: { 'x-request-id': 'req-filter-001' },
    ...reqOverrides,
  } as RequestWithContext;

  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    status: vi.fn((code: number) => {
      sentStatus = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      sentBody = body;
      return res;
    }),
  } as unknown as Response;

  const host = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;

  return {
    host,
    headers,
    getStatus: () => sentStatus,
    getBody: () => sentBody as Record<string, unknown>,
  };
}

describe('GlobalExceptionFilter & validation pipes', () => {
  it('formats HttpException with preserved status, message, errors, and requestId', () => {
    const logger = { emit: vi.fn() } as unknown as StructuredLoggerService;
    const metrics = { emitAlert: vi.fn() } as unknown as MetricsService;
    const config = new ConfigService<EnvConfig, true>({ NODE_ENV: 'production' } as EnvConfig);
    const filter = new GlobalExceptionFilter(logger, metrics, config);
    const ctx = createHost();

    filter.catch(new ConflictException('An account with this email already exists'), ctx.host);

    expect(ctx.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(ctx.headers['X-Request-Id']).toBe('req-filter-001');
    expect(ctx.getBody()).toMatchObject({
      statusCode: 409,
      error: 'Conflict',
      message: 'An account with this email already exists',
      path: '/api/v1/auth/register',
      requestId: 'req-filter-001',
    });
    expect(ctx.getBody().stack).toBeUndefined();
    expect(metrics.emitAlert).not.toHaveBeenCalled();
  });

  it('maps ZodError to 400 with field-level errors', () => {
    const filter = new GlobalExceptionFilter();
    const ctx = createHost();
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse({ email: 'not-an-email' });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    filter.catch(parsed.error, ctx.host);

    expect(ctx.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(ctx.getBody()).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
      requestId: 'req-filter-001',
    });
    expect(Array.isArray(ctx.getBody().errors)).toBe(true);
    expect((ctx.getBody().errors as string[])[0]).toContain('email:');
  });

  it('hides stack traces in production for 500 errors and emits a critical alert', () => {
    const logger = { emit: vi.fn() } as unknown as StructuredLoggerService;
    const metrics = { emitAlert: vi.fn() } as unknown as MetricsService;
    const config = new ConfigService<EnvConfig, true>({ NODE_ENV: 'production' } as EnvConfig);
    const filter = new GlobalExceptionFilter(logger, metrics, config);
    const ctx = createHost();

    filter.catch(new Error('DB crashed: postgresql://u:secretpass@db:5432/app'), ctx.host);

    expect(ctx.getStatus()).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(ctx.getBody()).toMatchObject({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'An unexpected internal server error occurred',
      requestId: 'req-filter-001',
    });
    expect(ctx.getBody().stack).toBeUndefined();
    expect(metrics.emitAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'http_5xx_exception',
        severity: 'critical',
      }),
    );
  });

  it('preserves structured metadata for NotImplementedException (501)', () => {
    const filter = new GlobalExceptionFilter();
    const ctx = createHost({ originalUrl: '/api/v1/repositories/repo-1/api-tests' });

    filter.catch(
      new NotImplementedException({
        code: 'GRAPHQL_FUTURE_ENHANCEMENT',
        protocol: 'graphql',
        status: 'future_enhancement',
        implemented: false,
        message: 'GraphQL API testing is marked as a future enhancement and is not implemented.',
      }),
      ctx.host,
    );

    expect(ctx.getStatus()).toBe(HttpStatus.NOT_IMPLEMENTED);
    expect(ctx.getBody()).toMatchObject({
      statusCode: 501,
      error: 'Not Implemented',
      code: 'GRAPHQL_FUTURE_ENHANCEMENT',
      protocol: 'graphql',
      status: 'future_enhancement',
      implemented: false,
      message: 'GraphQL API testing is marked as a future enhancement and is not implemented.',
      path: '/api/v1/repositories/repo-1/api-tests',
      requestId: 'req-filter-001',
    });
  });

  it('validates payloads with ZodValidationPipe and blocks prototype pollution keys', () => {
    const schema = z.object({
      email: z.string().email(),
      name: z.string().min(2),
    });
    const zodPipe = new ZodValidationPipe(schema);

    expect(zodPipe.transform({ email: 'alice@example.com', name: 'Alice' })).toEqual({
      email: 'alice@example.com',
      name: 'Alice',
    });

    expect(() => zodPipe.transform({ email: 'bad', name: 'A' })).toThrow(BadRequestException);

    const appPipe = new AppValidationPipe();
    const malicious = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(() => appPipe.transform(malicious, { type: 'body' })).toThrow(BadRequestException);
    expect(appPipe.transform({ ok: true }, { type: 'body' })).toEqual({ ok: true });
  });
});
