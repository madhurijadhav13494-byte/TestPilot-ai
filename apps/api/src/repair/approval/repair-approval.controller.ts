import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../../auth';
import type { RepairApprovalListResponse, RepairApprovalResponse } from './approval.types';
import { RepairApprovalService } from './repair-approval.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class RepairApprovalController {
  constructor(private readonly repairApprovalService: RepairApprovalService) {}

  @Post('repositories/:repositoryId/repair-proposals')
  @HttpCode(HttpStatus.CREATED)
  createProposal(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepairApprovalResponse> {
    return this.repairApprovalService.createProposal(
      req.authSession!.user.id,
      repositoryId,
      body,
    );
  }

  @Get('repositories/:repositoryId/repair-proposals')
  listProposals(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepairApprovalListResponse> {
    return this.repairApprovalService.listProposals(req.authSession!.user.id, repositoryId);
  }

  @Get('repair-proposals/:proposalId')
  getProposal(
    @Param('proposalId') proposalId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepairApprovalResponse> {
    return this.repairApprovalService.getProposal(req.authSession!.user.id, proposalId);
  }

  @Post('repair-proposals/:proposalId/approve')
  @HttpCode(HttpStatus.OK)
  approveProposal(
    @Param('proposalId') proposalId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepairApprovalResponse> {
    return this.repairApprovalService.approveProposal(
      req.authSession!.user.id,
      proposalId,
      body,
    );
  }

  @Post('repair-proposals/:proposalId/reject')
  @HttpCode(HttpStatus.OK)
  rejectProposal(
    @Param('proposalId') proposalId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepairApprovalResponse> {
    return this.repairApprovalService.rejectProposal(
      req.authSession!.user.id,
      proposalId,
      body,
    );
  }
}
