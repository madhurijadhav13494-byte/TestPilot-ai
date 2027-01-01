import { Inject, Injectable, LoggerService, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../config/env.schema';
import { redactString, redactValue } from '../config/secrets';

export type StructuredLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  timestamp: string;
  level: StructuredLogLevel;
  service: 'api';
  env: EnvConfig['NODE_ENV'];
  context: string;
  message: string;
  requestId?: string;
  traceId?: string;
  spanId?: string;
  trace?: string;
  meta?: Record<string, unknown>;
}

const LOG_LEVEL_WEIGHT: Record<StructuredLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export const LOG_WRITER = Symbol('LOG_WRITER');

export interface LogWriter {
  writeStdout(line: string): void;
  writeStderr(line: string): void;
}

const defaultWriter: LogWriter = {
  writeStdout: (line) => {
    process.stdout.write(`${line}\n`);
  },
  writeStderr: (line) => {
    process.stderr.write(`${line}\n`);
  },
};

function formatMessage(message: unknown): string {
  if (typeof message === 'string') {
    return redactString(message);
  }
  if (message instanceof Error) {
    return redactString(message.message);
  }
  try {
    return redactString(JSON.stringify(redactValue(message)));
  } catch {
    return String(message);
  }
}

@Injectable()
export class StructuredLoggerService implements LoggerService {
  private readonly minLevel: StructuredLogLevel;
  private readonly env: EnvConfig['NODE_ENV'];
  private readonly writer: LogWriter;

  constructor(
    @Optional() config?: ConfigService<EnvConfig, true>,
    @Optional() @Inject(LOG_WRITER) writer?: LogWriter,
  ) {
    this.minLevel = config?.get('LOG_LEVEL', { infer: true }) ?? 'info';
    this.env = config?.get('NODE_ENV', { infer: true }) ?? 'development';
    this.writer = writer ?? defaultWriter;
  }

  shouldLog(level: StructuredLogLevel): boolean {
    return LOG_LEVEL_WEIGHT[level] >= LOG_LEVEL_WEIGHT[this.minLevel];
  }

  emit(
    level: StructuredLogLevel,
    message: unknown,
    options?: {
      context?: string;
      requestId?: string;
      traceId?: string;
      spanId?: string;
      trace?: string;
      meta?: Record<string, unknown>;
    },
  ): StructuredLogEntry | null {
    if (!this.shouldLog(level)) {
      return null;
    }

    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service: 'api',
      env: this.env,
      context: options?.context ?? 'Application',
      message: formatMessage(message),
    };

    if (options?.requestId) {
      entry.requestId = options.requestId;
    }
    if (options?.traceId) {
      entry.traceId = options.traceId;
    }
    if (options?.spanId) {
      entry.spanId = options.spanId;
    }
    if (options?.trace) {
      entry.trace = redactString(options.trace);
    }
    if (options?.meta && Object.keys(options.meta).length > 0) {
      entry.meta = redactValue(options.meta) as Record<string, unknown>;
    }

    const serialized = JSON.stringify(entry);
    if (level === 'error' || level === 'warn') {
      this.writer.writeStderr(serialized);
    } else {
      this.writer.writeStdout(serialized);
    }
    return entry;
  }

  log(message: unknown, context?: string): void {
    this.emit('info', message, { context });
  }

  info(message: unknown, meta?: Record<string, unknown>, context?: string, requestId?: string): void {
    this.emit('info', message, { context, meta, requestId });
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.emit('error', message, { context, trace });
  }

  warn(message: unknown, context?: string): void {
    this.emit('warn', message, { context });
  }

  debug(message: unknown, context?: string): void {
    this.emit('debug', message, { context });
  }

  verbose(message: unknown, context?: string): void {
    this.emit('debug', message, { context });
  }
}
