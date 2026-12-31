import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { assertValidOrganizationId, extractOrganizationId } from './organization-context';
import {
  hasAnyRole,
  ORG_REQUIRED_METADATA_KEY,
  ORGANIZATION_ID_HEADER,
  OrganizationRole,
  ROLES_METADATA_KEY,
} from './rbac.constants';
import { RbacService } from './rbac.service';
import type { OrganizationScopedRequest } from './rbac.types';

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbacService: RbacService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<OrganizationScopedRequest>();
    const userId = req.authSession?.user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }

    const targets = [context.getHandler(), context.getClass()];
    const requiredRoles = this.reflector.getAllAndOverride<OrganizationRole[] | undefined>(
      ROLES_METADATA_KEY,
      targets,
    );
    const orgRequiredMeta = this.reflector.getAllAndOverride<boolean | undefined>(
      ORG_REQUIRED_METADATA_KEY,
      targets,
    );
    const requiresRoles = Array.isArray(requiredRoles) && requiredRoles.length > 0;
    const requiresOrganization = requiresRoles || orgRequiredMeta !== false;

    const extracted = extractOrganizationId(req);
    if (!extracted) {
      if (requiresOrganization) {
        throw new BadRequestException(
          `Organization context is required (provide ${ORGANIZATION_ID_HEADER} header or organizationId parameter)`,
        );
      }
      return true;
    }

    const organizationId = assertValidOrganizationId(extracted.organizationId);
    const orgContext = await this.rbacService.resolveOrganizationContext(
      userId,
      organizationId,
      extracted.source,
    );

    if (!orgContext) {
      throw new ForbiddenException('You do not have access to this organization');
    }

    req.organizationContext = orgContext;
    req.organizationId = orgContext.organizationId;

    if (requiresRoles && !hasAnyRole(orgContext.role, requiredRoles)) {
      throw new ForbiddenException(
        `Insufficient role permissions. Required one of: ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
