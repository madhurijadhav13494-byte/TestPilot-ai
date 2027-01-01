import { randomBytes, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { MetricsService } from '../monitoring';
import type { StructuredLoggerService } from './structured-logger.service';

export const REQUEST_ID_HEADER = 'x-request-id';
export const TRACEPARENT_HEADER = 'traceparent';

export interface RequestWithContext extends Request {
  requestId?: string;
  traceId?: string;
  spanId?: string;
}

const VALID_REQUEST_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;
const TRACEPARENT_PATTERN = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i;

export function resolveTraceContext(req: RequestWithContext): { traceId: string; spanId: string } {
  const incoming = req.headers[TRACEPARENT_HEADER];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  if (typeof candidate === 'string') {
    const match = candidate.trim().match(TRACEPARENT_PATTERN);
    if (match) {
      return {
        traceId: match[1].toLowerCase(),
        spanId: randomBytes(8).toString('hex'),
      };
    }
  }
  return {
    traceId: req.traceId ?? randomBytes(16).toString('hex'),
    spanId: req.spanId ?? randomBytes(8).toString('hex'),
  };
}

export function resolveRequestId(req: RequestWithContext): string {
  if (req.requestId) {
    return req.requestId;
  }
  const incoming = req.headers[REQUEST_ID_HEADER];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  if (typeof candidate === 'string' && VALID_REQUEST_ID_PATTERN.test(candidate.trim())) {
    return candidate.trim();
  }
  return randomUUID();
}

export function normalizeRoutePath(rawUrl: string): string {
  const pathOnly = rawUrl.split('?')[0] || '/';
  return pathOnly.replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    ':id',
  );
}

export function createRequestContextMiddleware(
  logger: StructuredLoggerService,
  metrics?: MetricsService,
) {
  return (req: RequestWithContext, res: Response, next: NextFunction): void => {
    const requestId = resolveRequestId(req);
    const { traceId, spanId } = resolveTraceContext(req);
    req.requestId = requestId;
    req.traceId = traceId;
    req.spanId = spanId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Trace-Id', traceId);

    const startedAt = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const roundedDurationMs = Math.round(durationMs * 100) / 100;
      const route = normalizeRoutePath(req.originalUrl || req.url || '/');
      const statusCode = res.statusCode;

      metrics?.recordHttpRequest({
        method: req.method,
        route,
        statusCode,
        durationMs: roundedDurationMs,
      });

      const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
      logger.emit(level, `${req.method} ${route} ${statusCode}`, {
        context: 'HTTP',
        requestId,
        traceId,
        spanId,
        meta: {
          method: req.method,
          path: route,
          statusCode,
          durationMs: roundedDurationMs,
        },
      });
    });

    next();
  };
}
