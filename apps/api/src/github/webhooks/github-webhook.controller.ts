import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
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
  async handleGithubWebhook(
    @Req() req: RawBodyRequest,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
    @Headers('x-github-event') eventType?: string,
    @Headers('x-github-delivery') deliveryId?: string,
    @Headers('x-hub-signature-256') signature256?: string,
    @Headers('x-webhook-async') asyncHeader?: string,
    @Query('async') asyncQuery?: string,
  ): Promise<WebhookProcessResult> {
    const rawBody =
      req.rawBody && Buffer.isBuffer(req.rawBody)
        ? req.rawBody
        : Buffer.from(JSON.stringify(body ?? {}), 'utf8');

    const result = await this.webhookService.handleWebhook(rawBody, body, {
      eventType,
      deliveryId,
      signature256,
      asyncMode: asyncHeader ?? asyncQuery,
    });

    if (typeof result.ackLatencyMs === 'number') {
      res.setHeader('X-Webhook-Ack-Ms', String(result.ackLatencyMs));
    }
    res.setHeader('X-Webhook-Sla-Ms', String(result.ackSlaMs ?? 5000));
    res.setHeader('X-Webhook-Processing-Mode', result.processingMode ?? 'async_worker');
    if (result.status === 'accepted') {
      res.status(HttpStatus.ACCEPTED);
    }

    return result;
  }
}
