import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DatabaseHealthStatus } from '../database';
import { HealthService } from './health.service';
import type {
  BackupHealthStatus,
  CacheHealthStatus,
  DeploymentHealthStatus,
  HealthResponse,
  NfrComplianceStatus,
  StorageHealthStatus,
} from './health.types';

@Controller('health')
export class HealthController {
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

  @Get('cache')
  async getCacheHealth(@Res({ passthrough: true }) res: Response): Promise<CacheHealthStatus> {
    const cache = await this.healthService.checkCache();
    res.status(cache.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return cache;
  }

  @Get('storage')
  async getStorageHealth(@Res({ passthrough: true }) res: Response): Promise<StorageHealthStatus> {
    const storage = await this.healthService.checkStorage();
    res.status(storage.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return storage;
  }

  @Get('deployment')
  async getDeploymentHealth(
    @Res({ passthrough: true }) res: Response,
  ): Promise<DeploymentHealthStatus> {
    const deployment = await this.healthService.checkDeployment();
    res.status(deployment.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return deployment;
  }

  @Get('backup')
  async getBackupHealth(@Res({ passthrough: true }) res: Response): Promise<BackupHealthStatus> {
    const backup = await this.healthService.checkBackup();
    res.status(backup.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return backup;
  }

  @Get('nfr')
  async getNfrCompliance(@Res({ passthrough: true }) res: Response): Promise<NfrComplianceStatus> {
    const nfr = await this.healthService.checkNfrCompliance();
    res.status(nfr.security.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return nfr;
  }
}
