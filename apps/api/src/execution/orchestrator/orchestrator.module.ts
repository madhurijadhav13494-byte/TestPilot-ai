import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth';
import { OrganizationsModule } from '../../organizations';
import { WorkerOrchestratorController } from './orchestrator.controller';
import { WorkerOrchestratorService } from './orchestrator.service';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [WorkerOrchestratorController],
  providers: [WorkerOrchestratorService],
  exports: [WorkerOrchestratorService],
})
export class WorkerOrchestratorModule {}
