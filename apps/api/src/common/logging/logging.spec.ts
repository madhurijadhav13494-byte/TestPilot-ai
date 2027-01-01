import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Response } from 'express';
import { PG_POOL } from '../database/database.constants';
import type { EnvConfig } from '../config/env.schema';
import { REDACTED_VALUE } from '../config/secrets';
import {
  createRequestContextMiddleware,
  normalizeRoutePath,
  resolveRequestId,
  type RequestWithContext,
} from './request-context.middleware';
import { StructuredLoggerService, type LogWriter } from './structured-logger.service';
import type { MetricsService } from '../monitoring';

function createMemoryWriter(): LogWriter & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    writeStdout: (line) => stdout.push(line),
    writeStderr: (line) => stderr.push(line),
  };
}

describe('StructuredLoggerService', () => {
  it('emits structured JSON logs, respects LOG_LEVEL, and redacts sensitive fields', () => {
    const writer = createMemoryWriter();
    const config = new ConfigService<EnvConfig, true>({
      NODE_ENV: 'production',
      LOG_LEVEL: 'info',
    } as EnvConfig);
    const logger = new StructuredLoggerService(config, writer);

    expect(logger.emit('debug', 'hidden debug message')).toBeNull();
    expect(writer.stdout).toHaveLength(0);

    logger.info(
      'User authenticated',
      {
        email: 'alice@example.com',
        password: 'PlainPassword123',
        databaseUrl: 'postgresql://app:dbpass@postgres:5432/db',
      },
      'AuthService',
      'req-123',
    );
    logger.error('Database failed: postgresql://app:dbpass@postgres:5432/db', 'stack', 'Database');

    expect(writer.stdout).toHaveLength(1);
    expect(writer.stderr).toHaveLength(1);

    const infoEntry = JSON.parse(writer.stdout[0]);
    expect(infoEntry).toMatchObject({
      level: 'info',
      service: 'api',
      env: 'production',
      context: 'AuthService',
      message: 'User authenticated',
      requestId: 'req-123',
      meta: {
        email: 'alice@example.com',
        password: REDACTED_VALUE,
        databaseUrl: REDACTED_VALUE,
      },
    });
    expect(typeof infoEntry.timestamp).toBe('string');

    const errorEntry = JSON.parse(writer.stderr[0]);
    expect(errorEntry.level).toBe('error');
    expect(errorEntry.message).toContain(REDACTED_VALUE);
    expect(errorEntry.message).not.toContain('dbpass');
  });

  it('propagates valid x-request-id, normalizes UUID paths, and records HTTP metrics', () => {
    const writer = createMemoryWriter();
    const logger = new StructuredLoggerService(
      new ConfigService<EnvConfig, true>({ NODE_ENV: 'test', LOG_LEVEL: 'debug' } as EnvConfig),
      writer,
    );
    const recordHttpRequest = vi.fn();
    const metrics = { recordHttpRequest } as unknown as MetricsService;

    const middleware = createRequestContextMiddleware(logger, metrics);

    let finishHandler: (() => void) | undefined;
    const req = {
      method: 'GET',
      originalUrl: '/api/v1/orgs/123e4567-e89b-12d3-a456-426614174000?tab=members',
      headers: { 'x-request-id': 'trace-abc-001' },
    } as unknown as RequestWithContext;
    const headers: Record<string, string> = {};
    const res = {
      statusCode: 200,
      setHeader: vi.fn((key: string, value: string) => {
        headers[key] = value;
      }),
      on: vi.fn((event: string, cb: () => void) => {
        if (event === 'finish') finishHandler = cb;
      }),
    } as unknown as Response;
    const next = vi.fn() as NextFunction;

    middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.requestId).toBe('trace-abc-001');
    expect(headers['X-Request-Id']).toBe('trace-abc-001');
    expect(normalizeRoutePath(req.originalUrl)).toBe('/api/v1/orgs/:id');

    finishHandler?.();
    expect(recordHttpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        route: '/api/v1/orgs/:id',
        statusCode: 200,
      }),
    );

    const logEntry = JSON.parse(writer.stdout[0]);
    expect(logEntry.requestId).toBe('trace-abc-001');
    expect(logEntry.context).toBe('HTTP');
    expect(logEntry.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(logEntry.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(headers['X-Trace-Id']).toBe(logEntry.traceId);
  });

  it('propagates incoming W3C traceparent trace ID into structured logs (NFR-010)', () => {
    const writer = createMemoryWriter();
    const logger = new StructuredLoggerService(
      new ConfigService<EnvConfig, true>({ NODE_ENV: 'test', LOG_LEVEL: 'info' } as EnvConfig),
      writer,
    );
    const middleware = createRequestContextMiddleware(logger);

    let finishHandler: (() => void) | undefined;
    const req = {
      method: 'POST',
      originalUrl: '/api/v1/orgs/123e4567-e89b-12d3-a456-426614174000/worker-jobs',
      headers: {
        traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
      },
    } as unknown as RequestWithContext;
    const headers: Record<string, string> = {};
    const res = {
      statusCode: 202,
      setHeader: vi.fn((key: string, value: string) => {
        headers[key] = value;
      }),
      on: vi.fn((event: string, cb: () => void) => {
        if (event === 'finish') finishHandler = cb;
      }),
    } as unknown as Response;

    middleware(req, res, vi.fn() as NextFunction);
    finishHandler?.();

    expect(req.traceId).toBe('0af7651916cd43dd8448eb211c80319c');
    expect(headers['X-Trace-Id']).toBe('0af7651916cd43dd8448eb211c80319c');
    const logEntry = JSON.parse(writer.stdout[0]);
    expect(logEntry.traceId).toBe('0af7651916cd43dd8448eb211c80319c');
    expect(logEntry.spanId).toMatch(/^[0-9a-f]{16}$/);
  });

  it('generates a UUID when incoming x-request-id is invalid or missing', () => {
    const req = { headers: { 'x-request-id': 'bad header value with spaces!' } } as unknown as RequestWithContext;
    const id = resolveRequestId(req);
    expect(id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('resolves StructuredLoggerService and AppModule dependencies through Nest DI', async () => {
    const prevEnv = {
      DATABASE_URL: process.env.DATABASE_URL,
      REDIS_URL: process.env.REDIS_URL,
      SESSION_SECRET: process.env.SESSION_SECRET,
      DATABASE_RUN_MIGRATIONS: process.env.DATABASE_RUN_MIGRATIONS,
    };
    process.env.DATABASE_URL = 'postgresql://teatpilot:teatpilot@127.0.0.1:5432/teatpilot';
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
    process.env.SESSION_SECRET = 'test-session-secret-that-is-at-least-32-chars';
    process.env.DATABASE_RUN_MIGRATIONS = 'false';

    try {
      const { AppModule } = await import('../../app.module');
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(PG_POOL)
        .useValue({
          query: vi.fn().mockResolvedValue({ rows: [] }),
          connect: vi.fn(),
          end: vi.fn().mockResolvedValue(undefined),
        })
        .compile();

      const app = moduleRef.createNestApplication();
      await app.init();

      const logger = app.get(StructuredLoggerService);
      expect(logger).toBeInstanceOf(StructuredLoggerService);
      expect(logger.shouldLog('info')).toBe(true);

      await app.close();
    } finally {
      for (const [key, value] of Object.entries(prevEnv)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });
});
