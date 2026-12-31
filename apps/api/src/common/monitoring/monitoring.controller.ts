import { Controller, Get, Header } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import type { MetricsSnapshot } from './monitoring.types';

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
}
