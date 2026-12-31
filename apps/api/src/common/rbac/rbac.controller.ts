import { Controller, ForbiddenException, Get, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest, SessionAuthGuard } from '../../auth';
import { CurrentOrganization, Roles } from './rbac.decorators';
import { RbacGuard } from './rbac.guard';
import { RbacService } from './rbac.service';
import type {
  OrganizationContext,
  RbacContextResponse,
  RbacMembershipsResponse,
  RbacRolesResponse,
} from './rbac.types';

@Controller('rbac')
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('roles')
  getRoles(): RbacRolesResponse {
    return this.rbacService.getRolesMetadata();
  }

  @Get('memberships')
  @UseGuards(SessionAuthGuard)
  async getMemberships(@Req() req: AuthenticatedRequest): Promise<RbacMembershipsResponse> {
    const userId = req.authSession?.user?.id;
    if (!userId) {
      throw new ForbiddenException('Authenticated user session is missing');
    }

    const memberships = await this.rbacService.listUserOrganizations(userId);
    return { memberships };
  }

  @Get('context')
  @UseGuards(SessionAuthGuard, RbacGuard)
  @Roles('admin', 'developer', 'qa_engineer', 'viewer')
  getContext(@CurrentOrganization() organizationContext: OrganizationContext | undefined): RbacContextResponse {
    if (!organizationContext) {
      throw new ForbiddenException('Organization-scoped request context is missing');
    }

    return {
      allowed: true,
      organizationContext,
    };
  }
}
