import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { ZodError } from 'zod';
import type { EnvConfig } from '../config/env.schema';
import { redactString } from '../config/secrets';
import { resolveRequestId, type RequestWithContext, StructuredLoggerService } from '../logging';
import { MetricsService } from '../monitoring';

export interface ErrorResponseEnvelope {
  statusCode: number;
  error: string;
  message: string;
  errors?: string[];
  code?: string;
  protocol?: string;
  status?: string;
  implemented?: boolean;
  path: string;
  timestamp: string;
  requestId: string;
  stack?: string;
}

const HTTP_STATUS_LABELS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Entity',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
  [HttpStatus.NOT_IMPLEMENTED]: 'Not Implemented',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
};

function extractHttpExceptionDetails(exception: HttpException): {
  statusCode: number;
  error: string;
  message: string;
  errors?: string[];
  code?: string;
  protocol?: string;
  status?: string;
  implemented?: boolean;
} {
  const statusCode = exception.getStatus();
  const defaultError = HTTP_STATUS_LABELS[statusCode] ?? 'Error';
  const rawResponse = exception.getResponse();

  if (typeof rawResponse === 'string') {
    return {
      statusCode,
      error: defaultError,
      message: rawResponse,
    };
  }

  if (rawResponse && typeof rawResponse === 'object') {
    const body = rawResponse as Record<string, unknown>;
    const rawErrors = body.errors;
    let errors: string[] | undefined;
    let message: string;

    if (Array.isArray(rawErrors)) {
      errors = rawErrors.map((item) => String(item));
    }

    if (Array.isArray(body.message)) {
      errors = body.message.map((item) => String(item));
      message = errors[0] ?? defaultError;
    } else if (typeof body.message === 'string') {
      message = body.message;
    } else {
      message = exception.message || defaultError;
    }

    const error = typeof body.error === 'string' ? body.error : defaultError;
    const code = typeof body.code === 'string' ? body.code : undefined;
    const protocol = typeof body.protocol === 'string' ? body.protocol : undefined;
    const status = typeof body.status === 'string' ? body.status : undefined;
    const implemented = typeof body.implemented === 'boolean' ? body.implemented : undefined;

    return {
      statusCode,
      error,
      message,
      ...(errors && errors.length > 0 ? { errors } : {}),
      ...(code ? { code } : {}),
      ...(protocol ? { protocol } : {}),
      ...(status ? { status } : {}),
      ...(implemented !== undefined ? { implemented } : {}),
    };
  }

  return {
    statusCode,
    error: defaultError,
    message: exception.message || defaultError,
  };
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    @Optional() private readonly logger?: StructuredLoggerService,
    @Optional() private readonly metrics?: MetricsService,
    @Optional() private readonly config?: ConfigService<EnvConfig, true>,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithContext>();

    const requestId = resolveRequestId(req);
    const path = (req.originalUrl || req.url || '/').split('?')[0] || '/';
    const timestamp = new Date().toISOString();
    const nodeEnv = this.config?.get('NODE_ENV', { infer: true }) ?? process.env.NODE_ENV;
    const includeStack = nodeEnv === 'development' || nodeEnv === 'test';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = HTTP_STATUS_LABELS[HttpStatus.INTERNAL_SERVER_ERROR];
    let message = 'An unexpected internal server error occurred';
    let errors: string[] | undefined;
    let code: string | undefined;
    let protocol: string | undefined;
    let status: string | undefined;
    let implemented: boolean | undefined;
    let stack: string | undefined;

    if (exception instanceof HttpException) {
      const details = extractHttpExceptionDetails(exception);
      statusCode = details.statusCode;
      error = details.error;
      message = details.message;
      errors = details.errors;
      code = details.code;
      protocol = details.protocol;
      status = details.status;
      implemented = details.implemented;
      stack = exception.stack;
    } else if (exception instanceof ZodError) {
      statusCode = HttpStatus.BAD_REQUEST;
      error = HTTP_STATUS_LABELS[HttpStatus.BAD_REQUEST];
      errors = exception.issues.map((issue) => {
        const field = issue.path.join('.');
        return field ? `${field}: ${issue.message}` : issue.message;
      });
      message = errors[0] ?? 'Validation failed';
      stack = exception.stack;
    } else if (exception instanceof SyntaxError && 'body' in exception) {
      statusCode = HttpStatus.BAD_REQUEST;
      error = HTTP_STATUS_LABELS[HttpStatus.BAD_REQUEST];
      message = 'Malformed JSON request payload';
      stack = exception.stack;
    } else if (exception instanceof Error) {
      stack = exception.stack;
    }

    const payload: ErrorResponseEnvelope = {
      statusCode,
      error,
      message: redactString(message),
      ...(errors ? { errors: errors.map((entry) => redactString(entry)) } : {}),
      ...(code ? { code: redactString(code) } : {}),
      ...(protocol ? { protocol: redactString(protocol) } : {}),
      ...(status ? { status: redactString(status) } : {}),
      ...(implemented !== undefined ? { implemented } : {}),
      path,
      timestamp,
      requestId,
      ...(includeStack && statusCode >= 500 && stack ? { stack: redactString(stack) } : {}),
    };

    const logLevel = statusCode >= 500 ? 'error' : 'warn';
    this.logger?.emit(logLevel, `${req.method} ${path} failed with ${statusCode}: ${payload.message}`, {
      context: 'GlobalExceptionFilter',
      requestId,
      trace: statusCode >= 500 && stack ? stack : undefined,
      meta: {
        method: req.method,
        path,
        statusCode,
        error,
      },
    });

    if (statusCode >= 500) {
      this.metrics?.emitAlert({
        name: 'http_5xx_exception',
        severity: 'critical',
        source: 'api',
        message: `${req.method} ${path} returned ${statusCode}`,
        metadata: {
          requestId,
          method: req.method,
          path,
          statusCode,
          errorMessage:
            exception instanceof Error ? redactString(exception.message) : String(exception),
        },
      });
    }

    if (typeof res.setHeader === 'function') {
      res.setHeader('X-Request-Id', requestId);
    }
    res.status(statusCode).json(payload);
  }
}
