import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../../auth';
import type {
  AcceptInvitationResponse,
  CreateInvitationResponse,
  InvitationSummary,
  InvitationsListResponse,
} from '../organizations.types';
import { InvitationsService } from './invitations.service';

@Controller('orgs/:orgId/invitations')
@UseGuards(SessionAuthGuard)
export class OrgInvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<CreateInvitationResponse> {
    return this.invitationsService.createInvitation(req.authSession!.user.id, orgId, body);
  }

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<InvitationsListResponse> {
    return this.invitationsService.listOrganizationInvitations(req.authSession!.user.id, orgId);
  }

  @Delete(':invitationId')
  @HttpCode(HttpStatus.OK)
  revoke(
    @Param('orgId') orgId: string,
    @Param('invitationId') invitationId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<InvitationSummary> {
    return this.invitationsService.revokeInvitation(
      req.authSession!.user.id,
      orgId,
      invitationId,
    );
  }

  @Post(':invitationId/revoke')
  @HttpCode(HttpStatus.OK)
  revokePost(
    @Param('orgId') orgId: string,
    @Param('invitationId') invitationId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<InvitationSummary> {
    return this.invitationsService.revokeInvitation(
      req.authSession!.user.id,
      orgId,
      invitationId,
    );
  }
}

@Controller('invitations')
@UseGuards(SessionAuthGuard)
export class UserInvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get('mine')
  listMine(@Req() req: AuthenticatedRequest): Promise<InvitationsListResponse> {
    return this.invitationsService.listUserPendingInvitations(req.authSession!.user.email);
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  acceptByToken(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<AcceptInvitationResponse> {
    return this.invitationsService.acceptByToken(req.authSession!.user, body);
  }

  @Post(':invitationId/accept')
  @HttpCode(HttpStatus.OK)
  acceptById(
    @Param('invitationId') invitationId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<AcceptInvitationResponse> {
    return this.invitationsService.acceptById(req.authSession!.user, invitationId);
  }
}
