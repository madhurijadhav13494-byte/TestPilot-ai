import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth';
import { OrganizationsModule } from '../../organizations';
import { ExecutionArtifactsController } from './artifacts.controller';
import { ExecutionArtifactsService } from './artifacts.service';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [ExecutionArtifactsController],
  providers: [ExecutionArtifactsService],
  exports: [ExecutionArtifactsService],
})
export class ExecutionArtifactsModule {}
