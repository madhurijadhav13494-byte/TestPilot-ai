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
import { AnalysisService } from './analysis.service';
import type { GraphSearchResponse, RepositoryAnalysisResponse } from './analysis.types';
import { KnowledgeGraphService } from './graph';
import { ImpactAnalysisService, type ImpactAnalysisResponse } from './impact';

@Controller('repositories/:repositoryId')
@UseGuards(SessionAuthGuard)
export class AnalysisController {
  constructor(
    private readonly analysisService: AnalysisService,
    private readonly knowledgeGraphService: KnowledgeGraphService,
    private readonly impactAnalysisService: ImpactAnalysisService,
  ) {}

  @Post('analysis')
  @HttpCode(HttpStatus.CREATED)
  runAnalysis(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryAnalysisResponse> {
    return this.analysisService.runAnalysis(req.authSession!.user.id, repositoryId, body);
  }

  @Get('analysis')
  listAnalyses(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; analyses: RepositoryAnalysisResponse[] }> {
    return this.analysisService.listAnalyses(req.authSession!.user.id, repositoryId);
  }

  @Get('analysis/:analysisId')
  getAnalysis(
    @Param('repositoryId') repositoryId: string,
    @Param('analysisId') analysisId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RepositoryAnalysisResponse> {
    return this.analysisService.getAnalysis(req.authSession!.user.id, repositoryId, analysisId);
  }

  @Get('graph/search')
  searchGraph(
    @Param('repositoryId') repositoryId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<GraphSearchResponse> {
    return this.knowledgeGraphService.searchGraph(req.authSession!.user.id, repositoryId, query);
  }

  @Post('impact-analysis')
  @HttpCode(HttpStatus.CREATED)
  runImpactAnalysis(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<ImpactAnalysisResponse> {
    return this.impactAnalysisService.runImpactAnalysis(
      req.authSession!.user.id,
      repositoryId,
      body,
    );
  }

  @Get('impact-analysis')
  listImpactAnalyses(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; impactAnalyses: ImpactAnalysisResponse[] }> {
    return this.impactAnalysisService.listImpactAnalyses(req.authSession!.user.id, repositoryId);
  }
}
