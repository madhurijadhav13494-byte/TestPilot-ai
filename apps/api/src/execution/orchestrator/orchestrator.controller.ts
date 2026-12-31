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
import { WorkerOrchestratorService } from './orchestrator.service';
import type { WorkerJobListResponse, WorkerJobSummary } from './orchestrator.types';

@Controller('orgs/:orgId/worker-jobs')
@UseGuards(SessionAuthGuard)
export class WorkerOrchestratorController {
  constructor(private readonly orchestrator: WorkerOrchestratorService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  enqueue(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<WorkerJobSummary> {
    return this.orchestrator.enqueueJob(req.authSession!.user.id, orgId, body);
  }

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<WorkerJobListResponse> {
    return this.orchestrator.listJobs(req.authSession!.user.id, orgId);
  }

  @Get(':jobId')
  getOne(
    @Param('orgId') orgId: string,
    @Param('jobId') jobId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<WorkerJobSummary> {
    return this.orchestrator.getJob(req.authSession!.user.id, orgId, jobId);
  }

  @Post(':jobId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('orgId') orgId: string,
    @Param('jobId') jobId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<WorkerJobSummary> {
    return this.orchestrator.cancelJob(req.authSession!.user.id, orgId, jobId);
  }
}
