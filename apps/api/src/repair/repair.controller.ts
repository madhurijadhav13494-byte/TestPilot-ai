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
import { RepairService } from './repair.service';
import type { TestRepairListResponse, TestRepairResponse } from './repair.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class RepairController {
  constructor(private readonly repairService: RepairService) {}

  @Post('executions/:executionId/failed-tests/:testId/repair')
  @HttpCode(HttpStatus.CREATED)
  createRepair(
    @Param('executionId') executionId: string,
    @Param('testId') testId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestRepairResponse> {
    return this.repairService.createRepairForFailedTest(
      req.authSession!.user.id,
      executionId,
      testId,
      body,
    );
  }

  @Get('repairs/:repairId')
  getRepair(
    @Param('repairId') repairId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestRepairResponse> {
    return this.repairService.getRepair(req.authSession!.user.id, repairId);
  }

  @Get('repositories/:repositoryId/repairs')
  listRepositoryRepairs(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestRepairListResponse> {
    return this.repairService.listRepositoryRepairs(req.authSession!.user.id, repositoryId);
  }

  @Post('repairs/:repairId/approve')
  @HttpCode(HttpStatus.OK)
  approveRepair(
    @Param('repairId') repairId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestRepairResponse> {
    return this.repairService.approveRepair(req.authSession!.user.id, repairId, body);
  }

  @Post('repairs/:repairId/reject')
  @HttpCode(HttpStatus.OK)
  rejectRepair(
    @Param('repairId') repairId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TestRepairResponse> {
    return this.repairService.rejectRepair(req.authSession!.user.id, repairId, body);
  }
}
