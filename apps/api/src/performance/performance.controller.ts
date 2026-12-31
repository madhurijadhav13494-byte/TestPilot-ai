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
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { PerformanceService } from './performance.service';
import type {
  PerformanceRunListResponse,
  PerformanceRunResponse,
} from './performance.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class PerformanceController {
  constructor(private readonly performanceService: PerformanceService) {}

  @Post('repositories/:repositoryId/performance-tests')
  @HttpCode(HttpStatus.CREATED)
  runPerformanceTest(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<PerformanceRunResponse> {
    return this.performanceService.runPerformanceTest(
      req.authSession!.user.id,
      repositoryId,
      body,
    );
  }

  @Get('repositories/:repositoryId/performance-tests')
  listPerformanceRuns(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<PerformanceRunListResponse> {
    return this.performanceService.listPerformanceRuns(
      req.authSession!.user.id,
      repositoryId,
    );
  }

  @Get('performance-runs/:id')
  getPerformanceRun(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<PerformanceRunResponse> {
    return this.performanceService.getPerformanceRun(
      req.authSession!.user.id,
      id,
    );
  }
}
