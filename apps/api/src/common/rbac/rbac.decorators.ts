import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import {
  ORG_REQUIRED_METADATA_KEY,
  OrganizationRole,
  ROLES_METADATA_KEY,
} from './rbac.constants';
import type { OrganizationContext, OrganizationScopedRequest } from './rbac.types';

export const Roles = (...roles: OrganizationRole[]) => SetMetadata(ROLES_METADATA_KEY, roles);

export const RequireOrganization = (required = true) =>
  SetMetadata(ORG_REQUIRED_METADATA_KEY, required);

export const CurrentOrganization = createParamDecorator(
  (_data: unknown, context: ExecutionContext): OrganizationContext | undefined => {
    const req = context.switchToHttp().getRequest<OrganizationScopedRequest>();
    return req.organizationContext;
  },
);

export const OrganizationId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string | undefined => {
    const req = context.switchToHttp().getRequest<OrganizationScopedRequest>();
    return req.organizationId ?? req.organizationContext?.organizationId;
  },
);
