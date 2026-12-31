import { Module } from '@nestjs/common';
import { ReportsNotificationsModule } from '../../reports/notifications';
import { ExecutionArtifactsModule } from '../artifacts';
import { WorkerApiController } from './worker-api.controller';
import { InternalWorkerAuthGuard } from './worker-api.guard';
import { WorkerApiService } from './worker-api.service';

@Module({
  imports: [ExecutionArtifactsModule, ReportsNotificationsModule],
  controllers: [WorkerApiController],
  providers: [InternalWorkerAuthGuard, WorkerApiService],
  exports: [WorkerApiService],
})
export class WorkerApiModule {}
