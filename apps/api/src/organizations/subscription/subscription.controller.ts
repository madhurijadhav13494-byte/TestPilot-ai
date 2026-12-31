import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../../auth';
import type { SubscriptionResponse } from '../organizations.types';
import { SubscriptionService } from './subscription.service';

@Controller('orgs/:orgId/subscription')
@UseGuards(SessionAuthGuard)
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  @Get()
  getSubscription(
    @Param('orgId') orgId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<SubscriptionResponse> {
    return this.subscriptionService.getSubscription(req.authSession!.user.id, orgId);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  updateSubscription(
    @Param('orgId') orgId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<SubscriptionResponse> {
    return this.subscriptionService.updateSubscription(req.authSession!.user.id, orgId, body);
  }
}
