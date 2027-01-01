import { BadRequestException, Body, Controller, Get, Header, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import type { DashboardSlaSnapshot, MetricsSnapshot } from './monitoring.types';

@Controller('metrics')
export class MonitoringController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  getMetrics(): MetricsSnapshot {
    return this.metrics.getSnapshot();
  }

  @Get('prometheus')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  getPrometheusMetrics(): string {
    return this.metrics.toPrometheusText();
  }

  @Post('dashboard-timing')
  @HttpCode(HttpStatus.ACCEPTED)
  recordDashboardTiming(@Body() body: { loadTimeMs?: unknown; route?: unknown }): DashboardSlaSnapshot {
    const rawLoad = body?.loadTimeMs;
    if (typeof rawLoad !== 'number' || !Number.isFinite(rawLoad) || rawLoad < 0 || rawLoad > 600_000) {
      throw new BadRequestException('loadTimeMs must be a finite number between 0 and 600000');
    }
    this.metrics.recordDashboardLoad(rawLoad);
    return this.metrics.getDashboardSla();
  }
}
