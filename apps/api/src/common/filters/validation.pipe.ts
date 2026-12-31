import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function assertNoForbiddenKeys(value: unknown, path = ''): void {
  if (value === null || value === undefined || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoForbiddenKeys(item, `${path}[${index}]`));
    return;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    const nextPath = path ? `${path}.${key}` : key;
    if (FORBIDDEN_KEYS.has(key)) {
      throw new BadRequestException({
        message: `Forbidden property key "${nextPath}" in request payload`,
        errors: [`Forbidden property key "${nextPath}"`],
      });
    }
    assertNoForbiddenKeys((value as Record<string, unknown>)[key], nextPath);
  }
}

export class ZodValidationPipe<T = unknown> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    assertNoForbiddenKeys(value);
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      const errors = parsed.error.issues.map((issue) => {
        const field = issue.path.join('.');
        return field ? `${field}: ${issue.message}` : issue.message;
      });
      throw new BadRequestException({
        message: errors[0] ?? 'Validation failed',
        errors,
      });
    }
    return parsed.data;
  }
}

@Injectable()
export class AppValidationPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    if (metadata.type === 'body' || metadata.type === 'query' || metadata.type === 'param') {
      assertNoForbiddenKeys(value);
    }

    if (metadata.type === 'body' && typeof value === 'object' && value !== null) {
      return value;
    }

    return value;
  }
}
