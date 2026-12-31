import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { ExecutionArtifactsModule } from './artifacts';
import { ExecutionController } from './execution.controller';
import { ExecutionService } from './execution.service';
import { WorkerOrchestratorModule } from './orchestrator';
import { WorkerApiModule } from './worker-api';

@Module({
  imports: [
    AuthModule,
    OrganizationsModule,
    WorkerOrchestratorModule,
    ExecutionArtifactsModule,
    WorkerApiModule,
  ],
  controllers: [ExecutionController],
  providers: [ExecutionService],
  exports: [ExecutionService, ExecutionArtifactsModule, WorkerApiModule],
})
export class ExecutionModule {}
