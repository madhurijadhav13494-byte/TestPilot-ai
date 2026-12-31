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
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { GithubInstallationsService } from './github-installations.service';
import { GithubRepositoriesService } from './github-repositories.service';
import type {
  GithubInstallationsListResponse,
  GithubInstallationSummary,
  GithubInstallFlowResponse,
  RepositoriesListResponse,
  RepositoryEventsListResponse,
  RepositorySummary,
} from './github.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class GithubIntegrationController {
  constructor(
    private readonly installationsService: GithubInstallationsService,
    private readonly repositoriesService: GithubRepositoriesService,
  ) {}

  @Get('installations/github')
  async startGithubInstallation(
    @Query('orgId') orgId: string | undefined,
    @Query('redirect') redirectFlag: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GithubInstallFlowResponse | void> {
    const result = await this.installationsService.getInstallFlow(req.authSession!.user.id, {
      orgId,
    });
    if (redirectFlag === 'true' && result.installUrl) {
      res.redirect(HttpStatus.FOUND, result.installUrl);
      return;
    }
    return result;
  }

  @Get('orgs/:orgId/installations')
  listOrgInstallations(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<GithubInstallationsListResponse> {
    return this.installationsService.listInstallations(req.authSession!.user.id, orgId);
  }

  @Post('orgs/:orgId/installations')
  @HttpCode(HttpStatus.CREATED)
  registerOrgInstallation(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<GithubInstallationSummary> {
    return this.installationsService.registerInstallation(req.authSession!.user.id, orgId, body);
  }

  @Get('orgs/:orgId/repositories')
  listRepositories(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoriesListResponse> {
    return this.repositoriesService.listRepositories(req.authSession!.user.id, orgId);
  }

  @Post('orgs/:orgId/repositories')
  @HttpCode(HttpStatus.CREATED)
  connectRepository(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositorySummary> {
    return this.repositoriesService.connectRepository(req.authSession!.user.id, orgId, body);
  }

  @Patch('orgs/:orgId/repositories/:repositoryId')
  updateRepository(
    @Param('orgId') orgId: string,
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositorySummary> {
    return this.repositoriesService.updateRepository(
      req.authSession!.user.id,
      orgId,
      repositoryId,
      body,
    );
  }

  @Delete('orgs/:orgId/repositories/:repositoryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  disconnectRepository(
    @Param('orgId') orgId: string,
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    return this.repositoriesService.disconnectRepository(
      req.authSession!.user.id,
      orgId,
      repositoryId,
    );
  }

  @Get('repositories/:repositoryId/events')
  listRepositoryEvents(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryEventsListResponse> {
    return this.repositoriesService.listRepositoryEvents(
      req.authSession!.user.id,
      repositoryId,
      query,
    );
  }

  @Get('orgs/:orgId/repositories/:repositoryId/events')
  listOrgRepositoryEvents(
    @Param('orgId') orgId: string,
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryEventsListResponse> {
    return this.repositoriesService.listRepositoryEvents(
      req.authSession!.user.id,
      repositoryId,
      query,
      orgId,
    );
  }
}
