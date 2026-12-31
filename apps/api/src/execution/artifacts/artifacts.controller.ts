import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../../auth';
import { ExecutionArtifactsService } from './artifacts.service';
import type {
  ExecutionArtifactListResponse,
  ExecutionArtifactResponse,
  ExecutionHistoryListResponse,
} from './artifacts.types';

@Controller('executions/:executionId')
@UseGuards(SessionAuthGuard)
export class ExecutionArtifactsController {
  constructor(private readonly artifactsService: ExecutionArtifactsService) {}

  @Get('artifacts')
  listArtifacts(
    @Param('executionId') executionId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ExecutionArtifactListResponse> {
    return this.artifactsService.listArtifacts(req.authSession!.user.id, executionId);
  }

  @Get('artifacts/:artifactId')
  getArtifact(
    @Param('executionId') executionId: string,
    @Param('artifactId') artifactId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ExecutionArtifactResponse> {
    return this.artifactsService.getArtifact(req.authSession!.user.id, executionId, artifactId);
  }

  @Get('history')
  listHistory(
    @Param('executionId') executionId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ExecutionHistoryListResponse> {
    return this.artifactsService.listHistory(req.authSession!.user.id, executionId);
  }
}
