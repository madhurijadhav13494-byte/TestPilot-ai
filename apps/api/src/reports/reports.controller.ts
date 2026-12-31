import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { ReportsService } from './reports.service';
import type {
  ExecutionHistorySearchResponse,
  NotificationListResponse,
  OrganizationNotificationSettingsResponse,
  TriggerPrSummaryResponse,
  WeeklyQualityReportListResponse,
  WeeklyQualityReportSingleResponse,
} from './reports.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('executions/:executionId/report')
  async downloadExecutionReport(
    @Param('executionId') executionId: string,
    @Query('format') format: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const download = await this.reportsService.generateExecutionReport(
      req.authSession!.user.id,
      executionId,
      format,
    );
    res.setHeader('Content-Type', download.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${download.filename}"`);
    res.setHeader('Content-Length', String(download.buffer.length));
    res.status(HttpStatus.OK).send(download.buffer);
  }

  @Post('executions/:executionId/pr-summary')
  @HttpCode(HttpStatus.CREATED)
  triggerPrSummary(
    @Param('executionId') executionId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<TriggerPrSummaryResponse> {
    return this.reportsService.triggerPrSummary(
      req.authSession!.user.id,
      executionId,
      body,
    );
  }

  @Get('orgs/:orgId/execution-history')
  searchExecutionHistory(
    @Param('orgId') orgId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<ExecutionHistorySearchResponse> {
    return this.reportsService.searchExecutionHistory(
      req.authSession!.user.id,
      orgId,
      query,
    );
  }

  @Get('orgs/:orgId/notification-settings')
  getNotificationSettings(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationNotificationSettingsResponse> {
    return this.reportsService.getNotificationSettings(req.authSession!.user.id, orgId);
  }

  @Put('orgs/:orgId/notification-settings')
  updateNotificationSettings(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationNotificationSettingsResponse> {
    return this.reportsService.updateNotificationSettings(
      req.authSession!.user.id,
      orgId,
      body,
    );
  }

  @Put('orgs/:orgId/notification-settings/me')
  updateMySubscription(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<OrganizationNotificationSettingsResponse> {
    return this.reportsService.updateMySubscription(
      req.authSession!.user.id,
      orgId,
      body,
    );
  }

  @Get('orgs/:orgId/notifications')
  listNotifications(
    @Param('orgId') orgId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<NotificationListResponse> {
    return this.reportsService.listNotifications(
      req.authSession!.user.id,
      orgId,
      query,
    );
  }

  @Get('orgs/:orgId/quality-report/weekly')
  getLatestWeeklyReport(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<WeeklyQualityReportSingleResponse> {
    return this.reportsService.getLatestWeeklyQualityReport(
      req.authSession!.user.id,
      orgId,
    );
  }

  @Post('orgs/:orgId/quality-report/weekly')
  @HttpCode(HttpStatus.CREATED)
  generateWeeklyReport(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<WeeklyQualityReportSingleResponse> {
    return this.reportsService.generateWeeklyQualityReport(
      req.authSession!.user.id,
      orgId,
      body,
    );
  }

  @Get('orgs/:orgId/quality-reports/weekly')
  listWeeklyReports(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<WeeklyQualityReportListResponse> {
    return this.reportsService.listWeeklyQualityReports(
      req.authSession!.user.id,
      orgId,
    );
  }
}
