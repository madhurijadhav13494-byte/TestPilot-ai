import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { DashboardService } from './dashboard.service';
import type { DashboardAggregateResponse } from './dashboard.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('orgs/:orgId/dashboard')
  getOrgDashboard(
    @Param('orgId') orgId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ): Promise<DashboardAggregateResponse> {
    return this.dashboardService.getOrganizationDashboard(
      req.authSession!.user.id,
      orgId,
      query,
    );
  }
}
