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
import { GenerationReviewService } from './review.service';
import type {
  ReviewQueueSummary,
  SaveApprovedTestsResponse,
  SavedRepositoryTest,
} from './review.types';

@Controller('repositories/:repositoryId/test-generations')
@UseGuards(SessionAuthGuard)
export class GenerationReviewController {
  constructor(private readonly reviewService: GenerationReviewService) {}

  @Get(':generationId/review')
  getReviewQueue(
    @Param('repositoryId') repositoryId: string,
    @Param('generationId') generationId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReviewQueueSummary> {
    return this.reviewService.getReviewQueue(
      req.authSession!.user.id,
      repositoryId,
      generationId,
    );
  }

  @Post(':generationId/approve')
  @HttpCode(HttpStatus.OK)
  approveTests(
    @Param('repositoryId') repositoryId: string,
    @Param('generationId') generationId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReviewQueueSummary> {
    return this.reviewService.setDecision(
      req.authSession!.user.id,
      repositoryId,
      generationId,
      'approved',
      body,
    );
  }

  @Post(':generationId/reject')
  @HttpCode(HttpStatus.OK)
  rejectTests(
    @Param('repositoryId') repositoryId: string,
    @Param('generationId') generationId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReviewQueueSummary> {
    return this.reviewService.setDecision(
      req.authSession!.user.id,
      repositoryId,
      generationId,
      'rejected',
      body,
    );
  }

  @Post(':generationId/save-approved')
  @HttpCode(HttpStatus.OK)
  saveApproved(
    @Param('repositoryId') repositoryId: string,
    @Param('generationId') generationId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<SaveApprovedTestsResponse> {
    return this.reviewService.saveApprovedTests(
      req.authSession!.user.id,
      repositoryId,
      generationId,
      body,
    );
  }

  @Get(':generationId/saved')
  listSaved(
    @Param('repositoryId') repositoryId: string,
    @Param('generationId') generationId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ generationId: string; repositoryId: string; savedTests: SavedRepositoryTest[] }> {
    return this.reviewService.listSavedTests(
      req.authSession!.user.id,
      repositoryId,
      generationId,
    );
  }
}
