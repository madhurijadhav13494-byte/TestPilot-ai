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
import { ExecutionService } from './execution.service';
import type { ExecutionListResponse, TestExecutionResponse } from './execution.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class ExecutionController {
  constructor(private readonly executionService: ExecutionService) {}

  @Post('repositories/:repositoryId/executions')
  @HttpCode(HttpStatus.CREATED)
  createExecution(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestExecutionResponse> {
    return this.executionService.createExecution(req.authSession!.user.id, repositoryId, body);
  }

  @Get('repositories/:repositoryId/executions')
  listExecutions(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ExecutionListResponse> {
    return this.executionService.listExecutions(req.authSession!.user.id, repositoryId);
  }

  @Get('executions/:executionId')
  getExecution(
    @Param('executionId') executionId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestExecutionResponse> {
    return this.executionService.getExecution(req.authSession!.user.id, executionId);
  }
}
