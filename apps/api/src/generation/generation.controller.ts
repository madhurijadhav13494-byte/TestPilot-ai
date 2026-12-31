import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { GenerationService } from './generation.service';
import type { TestGenerationResponse } from './generation.types';

@Controller('repositories/:repositoryId/test-generations')
@UseGuards(SessionAuthGuard)
export class GenerationController {
  constructor(private readonly generationService: GenerationService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  generateTests(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestGenerationResponse> {
    return this.generationService.generateTests(req.authSession!.user.id, repositoryId, body);
  }

  @Get()
  listGenerations(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; generations: TestGenerationResponse[] }> {
    return this.generationService.listGenerations(req.authSession!.user.id, repositoryId);
  }

  @Patch(':generationId/review')
  reviewGeneration(
    @Param('repositoryId') repositoryId: string,
    @Param('generationId') generationId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestGenerationResponse> {
    return this.generationService.reviewGeneration(
      req.authSession!.user.id,
      repositoryId,
      generationId,
      body,
    );
  }
}
