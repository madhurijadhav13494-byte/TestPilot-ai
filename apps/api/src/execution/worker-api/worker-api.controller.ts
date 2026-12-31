import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { InternalWorkerAuthGuard } from './worker-api.guard';
import { WorkerApiService, type SubmitWorkerResultsResponse } from './worker-api.service';

@Controller('internal/executions')
@UseGuards(InternalWorkerAuthGuard)
export class WorkerApiController {
  constructor(private readonly workerApiService: WorkerApiService) {}

  @Post(':executionId/results')
  @HttpCode(HttpStatus.OK)
  submitResults(
    @Param('executionId') executionId: string,
    @Body() body: unknown,
  ): Promise<SubmitWorkerResultsResponse> {
    return this.workerApiService.submitExecutionResults(executionId, body);
  }
}
