import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { WebhookProcessResult } from '../github.types';
import { GithubWebhookService } from './github-webhook.service';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

@Controller('webhooks/github')
export class GithubWebhookController {
  constructor(private readonly webhookService: GithubWebhookService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  handleGithubWebhook(
    @Req() req: RawBodyRequest,
    @Body() body: unknown,
    @Headers('x-github-event') eventType?: string,
    @Headers('x-github-delivery') deliveryId?: string,
    @Headers('x-hub-signature-256') signature256?: string,
  ): Promise<WebhookProcessResult> {
    const rawBody =
      req.rawBody && Buffer.isBuffer(req.rawBody)
        ? req.rawBody
        : Buffer.from(JSON.stringify(body ?? {}), 'utf8');

    return this.webhookService.handleWebhook(rawBody, body, {
      eventType,
      deliveryId,
      signature256,
    });
  }
}
