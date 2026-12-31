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
import {
  getGithubPermissionsManifest,
  type GithubPermissionsManifest,
} from './github-permissions';
import { GithubRepositoriesService } from './github-repositories.service';
import type {
  GithubInstallationsListResponse,
  GithubInstallationSummary,
  GithubInstallFlowResponse,
  RepositoriesListResponse,
  RepositoryBranchSummary,
  RepositoryCommitSummary,
  RepositoryComparisonResponse,
  RepositoryEventsListResponse,
  RepositorySummary,
  RepositorySyncResult,
  RepositorySyncRunSummary,
} from './github.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class GithubIntegrationController {
  constructor(
    private readonly installationsService: GithubInstallationsService,
    private readonly repositoriesService: GithubRepositoriesService,
  ) {}

  @Get('installations/github/permissions')
  getGithubPermissions(): GithubPermissionsManifest {
    return getGithubPermissionsManifest();
  }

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

  @Post('repositories/:repositoryId/sync')
  @HttpCode(HttpStatus.OK)
  syncRepository(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositorySyncResult> {
    return this.repositoriesService.syncRepository(req.authSession!.user.id, repositoryId, body);
  }

  @Post('orgs/:orgId/repositories/:repositoryId/sync')
  @HttpCode(HttpStatus.OK)
  syncOrgRepository(
    @Param('orgId') orgId: string,
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositorySyncResult> {
    return this.repositoriesService.syncRepository(
      req.authSession!.user.id,
      repositoryId,
      body,
      orgId,
    );
  }

  @Get('repositories/:repositoryId/branches')
  listRepositoryBranches(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; branches: RepositoryBranchSummary[] }> {
    return this.repositoriesService.listBranches(req.authSession!.user.id, repositoryId);
  }

  @Get('repositories/:repositoryId/commits')
  listRepositoryCommits(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; commits: RepositoryCommitSummary[] }> {
    return this.repositoriesService.listCommits(req.authSession!.user.id, repositoryId, query);
  }

  @Get('repositories/:repositoryId/sync-runs')
  listRepositorySyncRuns(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; syncRuns: RepositorySyncRunSummary[] }> {
    return this.repositoriesService.listSyncRuns(req.authSession!.user.id, repositoryId);
  }

  @Get('repositories/:repositoryId/compare')
  compareRepositoryRefs(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryComparisonResponse> {
    return this.repositoriesService.compareRefs(req.authSession!.user.id, repositoryId, query);
  }
}
