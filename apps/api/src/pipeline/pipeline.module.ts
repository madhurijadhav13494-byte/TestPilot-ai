import { Module } from '@nestjs/common';
import { AnalysisModule } from '../analysis';
import { AuthModule } from '../auth';
import { DatabaseModule } from '../common/database';
import { ExecutionModule } from '../execution';
import { WorkerOrchestratorModule } from '../execution/orchestrator';
import { GithubIntegrationModule } from '../github';
import { OrganizationsModule } from '../organizations';
import { RegressionModule } from '../regression';
import { PipelineController } from './pipeline.controller';
import { PipelineService } from './pipeline.service';

@Module({
  imports: [
    AuthModule,
    DatabaseModule,
    OrganizationsModule,
    GithubIntegrationModule,
    AnalysisModule,
    RegressionModule,
    ExecutionModule,
    WorkerOrchestratorModule,
  ],
  controllers: [PipelineController],
  providers: [PipelineService],
  exports: [PipelineService],
})
export class PipelineModule {}
