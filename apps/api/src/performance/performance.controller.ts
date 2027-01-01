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
import { PerformanceService } from './performance.service';
import type {
  PerformanceComparisonReportResponse,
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

  @Post('repositories/:repositoryId/performance-tests/compare')
  @HttpCode(HttpStatus.OK)
  comparePerformanceRuns(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<PerformanceComparisonReportResponse> {
    return this.performanceService.comparePerformanceRuns(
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

  @Get('performance-runs/:id/compare')
  comparePerformanceRunToBaseline(
    @Param('id') id: string,
    @Query('baselineRunId') baselineRunId: string | undefined,
    @Query('p95LatencyMs') p95LatencyMs: string | undefined,
    @Query('errorRatePercent') errorRatePercent: string | undefined,
    @Query('regressionPercent') regressionPercent: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<PerformanceComparisonReportResponse> {
    return this.performanceService.comparePerformanceRunToBaseline(
      req.authSession!.user.id,
      id,
      baselineRunId,
      { p95LatencyMs, errorRatePercent, regressionPercent },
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
