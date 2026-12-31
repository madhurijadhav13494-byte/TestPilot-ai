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
import { RegressionService } from './regression.service';
import type { RegressionSelectionResponse } from './regression.types';

@Controller('repositories/:repositoryId/regression-selection')
@UseGuards(SessionAuthGuard)
export class RegressionController {
  constructor(private readonly regressionService: RegressionService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createSelection(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<RegressionSelectionResponse> {
    return this.regressionService.createSelection(req.authSession!.user.id, repositoryId, body);
  }

  @Get()
  listSelections(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<{ repositoryId: string; selections: RegressionSelectionResponse[] }> {
    return this.regressionService.listSelections(req.authSession!.user.id, repositoryId);
  }

  @Get(':selectionId')
  getSelection(
    @Param('repositoryId') repositoryId: string,
    @Param('selectionId') selectionId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<RegressionSelectionResponse> {
    return this.regressionService.getSelection(
      req.authSession!.user.id,
      repositoryId,
      selectionId,
    );
  }
}
