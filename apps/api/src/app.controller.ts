import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { EnvConfig } from './common/config';
import { DatabaseHealthStatus, DatabaseService } from './common/database';
import { RbacService, RbacStatusPayload } from './common/rbac';

export interface HealthResponse {
  status: 'ok' | 'error';
  service: 'api';
  env: EnvConfig['NODE_ENV'];
  timestamp: string;
  database: DatabaseHealthStatus;
  rbac: RbacStatusPayload;
}

@Controller('health')
export class AppController {
  constructor(
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly database: DatabaseService,
    private readonly rbac: RbacService,
  ) {}

  @Get()
  async getHealth(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const database = await this.database.checkHealth();
    const healthy = database.status === 'ok';
    res.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);

    return {
      status: healthy ? 'ok' : 'error',
      service: 'api',
      env: this.config.get('NODE_ENV', { infer: true }),
      timestamp: new Date().toISOString(),
      database,
      rbac: this.rbac.getStatus(),
    };
  }

  @Get('database')
  async getDatabaseHealth(
    @Res({ passthrough: true }) res: Response,
  ): Promise<DatabaseHealthStatus> {
    const database = await this.database.checkHealth();
    res.status(database.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return database;
  }
}
