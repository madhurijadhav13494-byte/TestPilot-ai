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
import { BrowserService } from './browser.service';
import type {
  E2ERunArtifactsResponse,
  E2ERunListResponse,
  E2ERunResponse,
} from './browser.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class BrowserController {
  constructor(private readonly browserService: BrowserService) {}

  @Post('repositories/:repositoryId/e2e-tests')
  @HttpCode(HttpStatus.CREATED)
  runE2ETests(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<E2ERunResponse> {
    return this.browserService.runE2ETests(req.authSession!.user.id, repositoryId, body);
  }

  @Get('repositories/:repositoryId/e2e-tests')
  listE2ERuns(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<E2ERunListResponse> {
    return this.browserService.listE2ERuns(req.authSession!.user.id, repositoryId);
  }

  @Get('e2e-runs/:id')
  getE2ERun(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<E2ERunResponse> {
    return this.browserService.getE2ERun(req.authSession!.user.id, id);
  }

  @Get('e2e-runs/:id/artifacts')
  getE2ERunArtifacts(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<E2ERunArtifactsResponse> {
    return this.browserService.getE2ERunArtifacts(req.authSession!.user.id, id);
  }
}
