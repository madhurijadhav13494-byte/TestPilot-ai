import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import {
  InvitationsService,
  OrgInvitationsController,
  UserInvitationsController,
} from './invitations';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { SubscriptionController, SubscriptionService } from './subscription';

@Module({
  imports: [AuthModule],
  controllers: [
    OrganizationsController,
    OrgInvitationsController,
    UserInvitationsController,
    SubscriptionController,
  ],
  providers: [OrganizationsService, InvitationsService, SubscriptionService],
  exports: [OrganizationsService, InvitationsService, SubscriptionService],
})
export class OrganizationsModule {}
