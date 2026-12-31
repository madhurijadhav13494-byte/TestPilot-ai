import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrganizationsModule } from '../organizations';
import { GithubInstallationsService } from './github-installations.service';
import { GithubIntegrationController } from './github-integration.controller';
import { GithubRepositoriesService } from './github-repositories.service';
import { GithubSyncService } from './sync';
import { GithubWebhookController, GithubWebhookService } from './webhooks';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [GithubIntegrationController, GithubWebhookController],
  providers: [
    GithubInstallationsService,
    GithubRepositoriesService,
    GithubSyncService,
    GithubWebhookService,
  ],
  exports: [
    GithubInstallationsService,
    GithubRepositoriesService,
    GithubSyncService,
    GithubWebhookService,
  ],
})
export class GithubIntegrationModule {}
