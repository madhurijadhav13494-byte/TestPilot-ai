import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { PipelineService } from './pipeline.service';
import type { PipelineRunResponse, PipelineRunsListResponse } from './pipeline.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class PipelineController {
  constructor(private readonly pipelineService: PipelineService) {}

  @Post('ci/trigger')
  @HttpCode(HttpStatus.ACCEPTED)
  triggerCiPipeline(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<PipelineRunResponse> {
    return this.pipelineService.triggerFromApi(req.authSession!.user.id, body);
  }

  @Post('repositories/:repositoryId/pipeline-runs')
  @HttpCode(HttpStatus.ACCEPTED)
  triggerRepositoryPipeline(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<PipelineRunResponse> {
    return this.pipelineService.triggerFromApi(req.authSession!.user.id, body, repositoryId);
  }

  @Get('repositories/:repositoryId/pipeline-runs')
  listPipelineRuns(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<PipelineRunsListResponse> {
    return this.pipelineService.listPipelineRuns(req.authSession!.user.id, repositoryId, query);
  }

  @Get('repositories/:repositoryId/pipeline-runs/:runId')
  getPipelineRun(
    @Param('repositoryId') repositoryId: string,
    @Param('runId') runId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<PipelineRunResponse> {
    return this.pipelineService.getPipelineRun(req.authSession!.user.id, repositoryId, runId);
  }
}
