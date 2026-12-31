import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../../auth';
import { GithubChecksService } from './github-checks.service';
import type {
  OrganizationGithubSettingsResponse,
  PrCheckRunResponse,
  PrCheckRunsListResponse,
} from './github-checks.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class GithubChecksController {
  constructor(private readonly checksService: GithubChecksService) {}

  @Get('orgs/:orgId/github/settings')
  getOrgGithubSettings(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationGithubSettingsResponse> {
    return this.checksService.getOrgGithubSettings(req.authSession!.user.id, orgId);
  }

  @Patch('orgs/:orgId/github/settings')
  updateOrgGithubSettings(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationGithubSettingsResponse> {
    return this.checksService.updateOrgGithubSettings(req.authSession!.user.id, orgId, body);
  }

  @Get('repositories/:repositoryId/pr-checks')
  listPrChecks(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<PrCheckRunsListResponse> {
    return this.checksService.listPrChecks(req.authSession!.user.id, repositoryId, query);
  }

  @Post('repositories/:repositoryId/pr-checks')
  @HttpCode(HttpStatus.CREATED)
  publishPrCheck(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<PrCheckRunResponse> {
    return this.checksService.publishPrCheck(req.authSession!.user.id, repositoryId, body);
  }

  @Get('repositories/:repositoryId/pr-checks/:checkId')
  getPrCheck(
    @Param('repositoryId') repositoryId: string,
    @Param('checkId') checkId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<PrCheckRunResponse> {
    return this.checksService.getPrCheck(req.authSession!.user.id, repositoryId, checkId);
  }
}
