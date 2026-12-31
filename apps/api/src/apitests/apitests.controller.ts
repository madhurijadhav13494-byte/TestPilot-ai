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
import { ApiTestsService } from './apitests.service';
import type {
  ApiTestRunListResponse,
  ApiTestRunResponse,
  ApiTestingCapabilitiesResponse,
  DiscoverEndpointsResponse,
} from './apitests.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class ApiTestsController {
  constructor(private readonly apiTestsService: ApiTestsService) {}

  @Get('api-tests/capabilities')
  getCapabilities(): ApiTestingCapabilitiesResponse {
    return this.apiTestsService.getCapabilities();
  }

  @Post('repositories/:repositoryId/api-tests/discover')
  @HttpCode(HttpStatus.OK)
  discoverEndpoints(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<DiscoverEndpointsResponse> {
    return this.apiTestsService.discoverEndpoints(req.authSession!.user.id, repositoryId, body);
  }

  @Post('repositories/:repositoryId/api-tests')
  @HttpCode(HttpStatus.CREATED)
  runApiTests(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiTestRunResponse> {
    return this.apiTestsService.runApiTests(req.authSession!.user.id, repositoryId, body);
  }

  @Get('repositories/:repositoryId/api-tests')
  listApiTestRuns(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiTestRunListResponse> {
    return this.apiTestsService.listApiTestRuns(req.authSession!.user.id, repositoryId);
  }

  @Get('api-test-runs/:id')
  getApiTestRun(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiTestRunResponse> {
    return this.apiTestsService.getApiTestRun(req.authSession!.user.id, id);
  }
}
