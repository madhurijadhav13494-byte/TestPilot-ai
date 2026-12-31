import { Module } from '@nestjs/common';
import { ExecutionArtifactsModule } from '../artifacts';
import { WorkerApiController } from './worker-api.controller';
import { InternalWorkerAuthGuard } from './worker-api.guard';
import { WorkerApiService } from './worker-api.service';

@Module({
  imports: [ExecutionArtifactsModule],
  controllers: [WorkerApiController],
  providers: [InternalWorkerAuthGuard, WorkerApiService],
  exports: [WorkerApiService],
})
export class WorkerApiModule {}
