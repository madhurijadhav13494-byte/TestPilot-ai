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
import { CoverageService } from './coverage.service';
import type { CoverageReportResponse, RepositoryCoverageResponse } from './coverage.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class CoverageController {
  constructor(private readonly coverageService: CoverageService) {}

  @Post('executions/:executionId/coverage')
  @HttpCode(HttpStatus.CREATED)
  ingestCoverage(
    @Param('executionId') executionId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<CoverageReportResponse> {
    return this.coverageService.ingestCoverage(req.authSession!.user.id, executionId, body);
  }

  @Get('repositories/:repositoryId/coverage')
  getRepositoryCoverage(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryCoverageResponse> {
    return this.coverageService.getRepositoryCoverage(req.authSession!.user.id, repositoryId);
  }
}
