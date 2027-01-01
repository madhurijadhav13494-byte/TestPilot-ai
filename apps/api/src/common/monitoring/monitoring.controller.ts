import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { MetricsService } from './metrics.service';
import type {
  DashboardSlaSnapshot,
  MetricsSnapshot,
  TelemetryEventType,
  TelemetryResponse,
} from './monitoring.types';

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

  @Get('telemetry')
  getTelemetry(
    @Query('eventType') rawEventType?: string,
    @Query('limit') rawLimit?: string,
  ): TelemetryResponse {
    let eventType: TelemetryEventType | undefined;
    if (rawEventType !== undefined && rawEventType !== '') {
      if (rawEventType !== 'execution' && rawEventType !== 'ai_action') {
        throw new BadRequestException("eventType must be 'execution' or 'ai_action'");
      }
      eventType = rawEventType;
    }

    let limit: number | undefined;
    if (rawLimit !== undefined && rawLimit !== '') {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        throw new BadRequestException('limit must be an integer between 1 and 100');
      }
      limit = parsed;
    }

    return this.metrics.getTelemetryResponse({ eventType, limit });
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
