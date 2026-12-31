import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { ExecutionController } from './execution.controller';
import { ExecutionService } from './execution.service';
import { WorkerOrchestratorModule } from './orchestrator';

@Module({
  imports: [AuthModule, OrganizationsModule, WorkerOrchestratorModule],
  controllers: [ExecutionController],
  providers: [ExecutionService],
  exports: [ExecutionService],
})
export class ExecutionModule {}
