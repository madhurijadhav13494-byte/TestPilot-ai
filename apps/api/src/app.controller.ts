import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DatabaseHealthStatus } from './common/database';
import { HealthResponse, HealthService } from './common/health';

export type { HealthResponse };

@Controller('health')
export class AppController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  async getHealth(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const payload = await this.healthService.getHealth();
    res.status(payload.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return payload;
  }

  @Get('database')
  async getDatabaseHealth(
    @Res({ passthrough: true }) res: Response,
  ): Promise<DatabaseHealthStatus> {
    const database = await this.healthService.checkDatabase();
    res.status(database.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return database;
  }
}
