import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthModule } from './auth';
import { AppConfigModule } from './common/config';
import { DatabaseModule } from './common/database';
import { AppValidationPipe, GlobalExceptionFilter } from './common/filters';
import { HealthModule } from './common/health';
import { LoggingModule } from './common/logging';
import { MonitoringModule } from './common/monitoring';
import { RbacModule } from './common/rbac';

@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    MonitoringModule,
    DatabaseModule,
    AuthModule,
    RbacModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_PIPE,
      useClass: AppValidationPipe,
    },
  ],
})
export class AppModule {}
