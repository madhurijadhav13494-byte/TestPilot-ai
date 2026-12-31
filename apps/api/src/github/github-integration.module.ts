import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { WorkerOrchestratorModule } from '../execution/orchestrator';
import { OrganizationsModule } from '../organizations';
import { GithubChecksController, GithubChecksService } from './checks';
import { GithubInstallationsService } from './github-installations.service';
import { GithubIntegrationController } from './github-integration.controller';
import { GithubRepositoriesService } from './github-repositories.service';
import { GithubSyncService } from './sync';
import { GithubWebhookController, GithubWebhookService } from './webhooks';

@Module({
  imports: [AuthModule, OrganizationsModule, WorkerOrchestratorModule],
  controllers: [GithubIntegrationController, GithubChecksController, GithubWebhookController],
  providers: [
    GithubInstallationsService,
    GithubRepositoriesService,
    GithubSyncService,
    GithubWebhookService,
    GithubChecksService,
  ],
  exports: [
    GithubInstallationsService,
    GithubRepositoriesService,
    GithubSyncService,
    GithubWebhookService,
    GithubChecksService,
  ],
})
export class GithubIntegrationModule {}
