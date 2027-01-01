import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { GenerationController } from './generation.controller';
import { GenerationService } from './generation.service';
import { LlmClientService } from './llm-client';
import { GenerationReviewController, GenerationReviewService } from './review';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [GenerationController, GenerationReviewController],
  providers: [GenerationService, GenerationReviewService, LlmClientService],
  exports: [GenerationService, GenerationReviewService, LlmClientService],
})
export class GenerationModule {}
