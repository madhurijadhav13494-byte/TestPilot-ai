import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import type { WebhookProcessResult } from '../github.types';
import { GithubSyncService, parseGithubWebhookPayload } from '../sync';

export interface GithubWebhookHeaders {
  eventType?: string;
  deliveryId?: string;
  signature256?: string;
}

export function computeGithubWebhookSignature(rawBody: Buffer, secret: string): string {
  const digest = createHmac('sha256', secret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

export function verifyGithubWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = computeGithubWebhookSignature(rawBody, secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

@Injectable()
export class GithubWebhookService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly syncService: GithubSyncService,
  ) {}

  async handleWebhook(
    rawBody: Buffer,
    payload: unknown,
    headers: GithubWebhookHeaders,
  ): Promise<WebhookProcessResult> {
    const webhookSecret = this.config.get('GITHUB_WEBHOOK_SECRET', { infer: true });
    if (!webhookSecret) {
      throw new ServiceUnavailableException('GitHub webhook secret is not configured');
    }

    const deliveryId = headers.deliveryId?.trim();
    if (!deliveryId) {
      throw new BadRequestException('Missing X-GitHub-Delivery header');
    }

    const eventHeader = headers.eventType?.trim();
    if (!eventHeader) {
      throw new BadRequestException('Missing X-GitHub-Event header');
    }

    if (!verifyGithubWebhookSignature(rawBody, headers.signature256, webhookSecret)) {
      throw new UnauthorizedException('Invalid GitHub webhook signature');
    }

    const parsed = parseGithubWebhookPayload(eventHeader, payload);
    const payloadHash = createHash('sha256').update(rawBody).digest('hex');

    return this.database.withTransaction(async (client) => {
      const existing = await client.query<{
        delivery_id: string;
        repository_id: string | null;
      }>(
        `SELECT delivery_id, repository_id
         FROM webhook_deliveries
         WHERE delivery_id = $1
         LIMIT 1`,
        [deliveryId],
      );

      if (existing.rows.length > 0) {
        return {
          status: 'duplicate',
          duplicate: true,
          deliveryId,
          eventType: parsed.eventType,
          repositoryId: existing.rows[0].repository_id,
          eventId: null,
          changedFilesCount: 0,
          commitsCount: 0,
          branch: parsed.branch,
          commitSha: parsed.commitSha,
        };
      }

      let synced: {
        organizationId: string;
        repositoryId: string;
        eventId: string | null;
      } | null = null;

      if (parsed.eventType === 'push' || parsed.eventType === 'pull_request') {
        synced = await this.syncService.recordEventForRepository(
          client,
          deliveryId,
          parsed,
          payload,
        );
      }

      const deliveryStatus =
        parsed.eventType === 'ping' || synced ? 'processed' : 'ignored';

      await client.query(
        `INSERT INTO webhook_deliveries (
           delivery_id,
           event_type,
           organization_id,
           repository_id,
           signature_valid,
           status,
           payload_hash
         )
         VALUES ($1, $2, $3, $4, true, $5, $6)
         ON CONFLICT (delivery_id) DO NOTHING`,
        [
          deliveryId,
          parsed.eventType,
          synced?.organizationId ?? null,
          synced?.repositoryId ?? null,
          deliveryStatus,
          payloadHash,
        ],
      );

      return {
        status: deliveryStatus,
        duplicate: false,
        deliveryId,
        eventType: parsed.eventType,
        repositoryId: synced?.repositoryId ?? null,
        eventId: synced?.eventId ?? null,
        changedFilesCount: parsed.changedFiles.length,
        commitsCount: parsed.commits.length,
        branch: parsed.branch,
        commitSha: parsed.commitSha,
      };
    });
  }
}
