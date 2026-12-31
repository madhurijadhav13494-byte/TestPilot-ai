import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { OrganizationsService } from './organizations.service';
import type {
  OrganizationListResponse,
  OrganizationMembersResponse,
  OrganizationSummary,
  UpdateMemberRoleResponse,
} from './organizations.types';

@Controller('orgs')
@UseGuards(SessionAuthGuard)
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationSummary> {
    return this.organizationsService.createOrganization(req.authSession!.user.id, body);
  }

  @Get()
  list(@Req() req: AuthenticatedRequest): Promise<OrganizationListResponse> {
    return this.organizationsService.listOrganizations(req.authSession!.user.id);
  }

  @Get(':orgId')
  getOne(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationSummary> {
    return this.organizationsService.getOrganization(req.authSession!.user.id, orgId);
  }

  @Get(':orgId/members')
  listMembers(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationMembersResponse> {
    return this.organizationsService.listMembers(req.authSession!.user.id, orgId);
  }

  @Patch(':orgId/members/:userId')
  updateMemberRole(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<UpdateMemberRoleResponse> {
    return this.organizationsService.updateMemberRole(
      req.authSession!.user.id,
      orgId,
      userId,
      body,
    );
  }

  @Delete(':orgId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMember(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.organizationsService.removeMember(req.authSession!.user.id, orgId, userId);
  }
}
