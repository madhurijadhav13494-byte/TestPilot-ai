import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { WorkerOrchestratorModule } from '../execution/orchestrator';
import { OrganizationsModule } from '../organizations';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';
import { KnowledgeGraphService } from './graph';

@Module({
  imports: [AuthModule, OrganizationsModule, WorkerOrchestratorModule],
  controllers: [AnalysisController],
  providers: [AnalysisService, KnowledgeGraphService],
  exports: [AnalysisService, KnowledgeGraphService],
})
export class AnalysisModule {}
