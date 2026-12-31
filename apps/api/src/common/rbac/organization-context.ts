import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import { ORGANIZATION_ID_HEADER, isValidUuid } from './rbac.constants';
import type {
  ExtractedOrganizationId,
  OrganizationContext,
  OrganizationScopedRequest,
} from './rbac.types';

function readNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
    const trimmed = value[0].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function readRecordField(record: unknown, key: string): string | null {
  if (typeof record !== 'object' || record === null) {
    return null;
  }
  return readNonEmptyString((record as Record<string, unknown>)[key]);
}

export function extractOrganizationId(req: Request): ExtractedOrganizationId | null {
  const headerValue = req.headers[ORGANIZATION_ID_HEADER];
  if (Array.isArray(headerValue)) {
    const normalized = headerValue
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    if (normalized.length > 1) {
      throw new BadRequestException(
        `Multiple ${ORGANIZATION_ID_HEADER} header values are not allowed`,
      );
    }
    if (normalized.length === 1) {
      return { organizationId: normalized[0], source: 'header' };
    }
  } else {
    const singleHeader = readNonEmptyString(headerValue);
    if (singleHeader) {
      return { organizationId: singleHeader, source: 'header' };
    }
  }

  const paramOrgId =
    readRecordField(req.params, 'organizationId') ?? readRecordField(req.params, 'orgId');
  if (paramOrgId) {
    return { organizationId: paramOrgId, source: 'param' };
  }

  const queryOrgId =
    readRecordField(req.query, 'organizationId') ?? readRecordField(req.query, 'orgId');
  if (queryOrgId) {
    return { organizationId: queryOrgId, source: 'query' };
  }

  const bodyOrgId =
    readRecordField(req.body, 'organizationId') ?? readRecordField(req.body, 'orgId');
  if (bodyOrgId) {
    return { organizationId: bodyOrgId, source: 'body' };
  }

  return null;
}

export function assertValidOrganizationId(organizationId: string): string {
  const trimmed = organizationId.trim();
  if (!isValidUuid(trimmed)) {
    throw new BadRequestException('Invalid organization ID format');
  }
  return trimmed;
}

export function requireOrganizationContext(req: OrganizationScopedRequest): OrganizationContext {
  if (!req.organizationContext) {
    throw new ForbiddenException('Organization-scoped request context is missing');
  }
  return req.organizationContext;
}

export function assertSameOrganization(
  context: OrganizationContext,
  resourceOrganizationId: string,
): void {
  if (context.organizationId.toLowerCase() !== resourceOrganizationId.trim().toLowerCase()) {
    throw new ForbiddenException('Cross-tenant resource access is forbidden');
  }
}
