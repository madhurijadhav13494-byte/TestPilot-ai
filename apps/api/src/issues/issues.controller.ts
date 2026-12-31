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
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { IssuesService } from './issues.service';
import type {
  FailureAnalysisResponse,
  IssueListResponse,
  IssueReport,
} from './issues.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class IssuesController {
  constructor(private readonly issuesService: IssuesService) {}

  @Post('executions/:executionId/failure-analysis')
  @HttpCode(HttpStatus.CREATED)
  runFailureAnalysis(
    @Param('executionId') executionId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<FailureAnalysisResponse> {
    return this.issuesService.runFailureAnalysis(
      req.authSession!.user.id,
      executionId,
      body,
    );
  }

  @Get('issues')
  listIssues(
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<IssueListResponse> {
    return this.issuesService.listIssues(req.authSession!.user.id, query);
  }

  @Get('repositories/:repositoryId/issues')
  listRepositoryIssues(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<IssueListResponse> {
    return this.issuesService.listIssues(req.authSession!.user.id, {
      ...query,
      repositoryId,
    });
  }

  @Get('issues/:issueId')
  getIssue(
    @Param('issueId') issueId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<IssueReport> {
    return this.issuesService.getIssue(req.authSession!.user.id, issueId);
  }

  @Patch('issues/:issueId/status')
  updateIssueStatus(
    @Param('issueId') issueId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<IssueReport> {
    return this.issuesService.updateIssueStatus(
      req.authSession!.user.id,
      issueId,
      body,
    );
  }
}
