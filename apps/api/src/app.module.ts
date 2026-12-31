import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AnalysisModule } from './analysis';
import { ApiTestsModule } from './apitests';
import { AuthModule } from './auth';
import { BrowserModule } from './browser';
import { AppConfigModule } from './common/config';
import { DatabaseModule } from './common/database';
import { AppValidationPipe, GlobalExceptionFilter } from './common/filters';
import { HealthModule } from './common/health';
import { LoggingModule } from './common/logging';
import { MonitoringModule } from './common/monitoring';
import { RbacModule } from './common/rbac';
import { CoverageModule } from './coverage';
import { DashboardModule } from './dashboard';
import { ExecutionModule } from './execution';
import { WorkerOrchestratorModule } from './execution/orchestrator';
import { GenerationModule } from './generation';
import { GithubIntegrationModule } from './github';
import { IssuesModule } from './issues';
import { OrganizationsModule } from './organizations';
import { PerformanceModule } from './performance';
import { PipelineModule } from './pipeline';
import { RegressionModule } from './regression';
import { RepairApprovalModule, RepairModule } from './repair';
import { ReportsModule } from './reports';
import { SecurityModule } from './security';

@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    MonitoringModule,
    DatabaseModule,
    AuthModule,
    RbacModule,
    OrganizationsModule,
    GithubIntegrationModule,
    WorkerOrchestratorModule,
    ExecutionModule,
    AnalysisModule,
    GenerationModule,
    RegressionModule,
    IssuesModule,
    ApiTestsModule,
    BrowserModule,
    CoverageModule,
    PerformanceModule,
    PipelineModule,
    SecurityModule,
    DashboardModule,
    ReportsModule,
    RepairApprovalModule,
    RepairModule,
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
