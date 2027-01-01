import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { MetricsService, WEBHOOK_ACK_SLA_MS } from '../../common/monitoring';
import type { WebhookProcessResult } from '../github.types';
import { GithubSyncService, parseGithubWebhookPayload } from '../sync';

const WEBHOOK_HOOK_ACK_DEADLINE_MS = 4500;

export interface GithubWebhookHeaders {
  eventType?: string;
  deliveryId?: string;
  signature256?: string;
  asyncMode?: boolean | string;
}

export interface GithubWebhookEventContext {
  organizationId: string;
  repositoryId: string;
  eventId: string | null;
  deliveryId: string;
  eventType: 'push' | 'pull_request';
  action: string | null;
  branch: string | null;
  commitSha: string | null;
  prNumber: number | null;
  prTitle: string | null;
  changedFiles: string[];
}

export interface GithubWebhookEventHookResult {
  pipelineRunId?: string | null;
  pipelineStatus?: string | null;
}

export type GithubWebhookEventHook = (
  context: GithubWebhookEventContext,
) => Promise<GithubWebhookEventHookResult | void>;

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
  private readonly logger = new Logger(GithubWebhookService.name);
  private readonly eventHooks: GithubWebhookEventHook[] = [];

  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly syncService: GithubSyncService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  registerEventHook(hook: GithubWebhookEventHook): void {
    if (!this.eventHooks.includes(hook)) {
      this.eventHooks.push(hook);
    }
  }

  private async runEventHooks(
    deliveryId: string,
    eventContext: GithubWebhookEventContext,
  ): Promise<GithubWebhookEventHookResult> {
    const merged: GithubWebhookEventHookResult = {};
    for (const hook of this.eventHooks) {
      try {
        const hookResult = await hook(eventContext);
        if (hookResult?.pipelineRunId) {
          merged.pipelineRunId = hookResult.pipelineRunId;
        }
        if (hookResult?.pipelineStatus) {
          merged.pipelineStatus = hookResult.pipelineStatus;
        }
      } catch (err) {
        this.logger.warn(
          `Webhook event hook failed for delivery ${deliveryId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return merged;
  }

  async handleWebhook(
    rawBody: Buffer,
    payload: unknown,
    headers: GithubWebhookHeaders,
  ): Promise<WebhookProcessResult> {
    const startedAt = process.hrtime.bigint();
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
    const asyncRequested =
      headers.asyncMode === true ||
      (typeof headers.asyncMode === 'string' &&
        ['true', '1', 'yes'].includes(headers.asyncMode.trim().toLowerCase()));
    const encryptionKey =
      this.config.get('DATA_ENCRYPTION_KEY', { infer: true }) ??
      this.config.get('SESSION_SECRET', { infer: true });
    const initialProcessingMode = asyncRequested ? 'async' : 'async_worker';

    const outcome: {
      synced: {
        organizationId: string;
        repositoryId: string;
        eventId: string | null;
        encryptedAtRest: boolean;
      } | null;
      result: WebhookProcessResult;
    } = await this.database.withTransaction(async (client) => {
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
          synced: null as {
            organizationId: string;
            repositoryId: string;
            eventId: string | null;
            encryptedAtRest: boolean;
          } | null,
          result: {
            status: 'duplicate' as const,
            duplicate: true,
            deliveryId,
            eventType: parsed.eventType,
            repositoryId: existing.rows[0].repository_id,
            eventId: null,
            changedFilesCount: 0,
            commitsCount: 0,
            branch: parsed.branch,
            commitSha: parsed.commitSha,
          },
        };
      }

      let synced: {
        organizationId: string;
        repositoryId: string;
        eventId: string | null;
        encryptedAtRest: boolean;
      } | null = null;

      if (parsed.eventType === 'push' || parsed.eventType === 'pull_request') {
        synced = await this.syncService.recordEventForRepository(
          client,
          deliveryId,
          parsed,
          payload,
          encryptionKey,
        );
      }

      const deliveryStatus: 'processed' | 'ignored' =
        parsed.eventType === 'ping' || synced ? 'processed' : 'ignored';
      const preAckMs = Math.round((Number(process.hrtime.bigint() - startedAt) / 1_000_000) * 100) / 100;

      await client.query(
        `INSERT INTO webhook_deliveries (
           delivery_id,
           event_type,
           organization_id,
           repository_id,
           signature_valid,
           status,
           payload_hash,
           ack_latency_ms,
           processing_mode
         )
         VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8)
         ON CONFLICT (delivery_id) DO NOTHING`,
        [
          deliveryId,
          parsed.eventType,
          synced?.organizationId ?? null,
          synced?.repositoryId ?? null,
          deliveryStatus,
          payloadHash,
          preAckMs,
          initialProcessingMode,
        ],
      );

      return {
        synced,
        result: {
          status: asyncRequested && deliveryStatus === 'processed' ? ('accepted' as const) : deliveryStatus,
          duplicate: false,
          deliveryId,
          eventType: parsed.eventType,
          repositoryId: synced?.repositoryId ?? null,
          eventId: synced?.eventId ?? null,
          changedFilesCount: parsed.changedFiles.length,
          commitsCount: parsed.commits.length,
          branch: parsed.branch,
          commitSha: parsed.commitSha,
          processingMode: initialProcessingMode,
          encryptedAtRest: synced?.encryptedAtRest ?? false,
        },
      };
    });

    if (
      !outcome.result.duplicate &&
      outcome.synced &&
      (parsed.eventType === 'push' || parsed.eventType === 'pull_request') &&
      this.eventHooks.length > 0
    ) {
      const eventContext: GithubWebhookEventContext = {
        organizationId: outcome.synced.organizationId,
        repositoryId: outcome.synced.repositoryId,
        eventId: outcome.synced.eventId,
        deliveryId,
        eventType: parsed.eventType,
        action: parsed.action,
        branch: parsed.branch,
        commitSha: parsed.commitSha,
        prNumber: parsed.prNumber,
        prTitle: parsed.prTitle,
        changedFiles: parsed.changedFiles,
      };

      if (asyncRequested) {
        // NFR-005: Acknowledge immediately and dispatch downstream hooks asynchronously.
        setImmediate(() => {
          void this.runEventHooks(deliveryId, eventContext);
        });
        outcome.result.processingMode = 'async';
      } else {
        // NFR-005: Bound acknowledgment wait under 5s SLA; defer remaining hook work asynchronously if slower.
        let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
        const hookPromise = this.runEventHooks(deliveryId, eventContext);
        const raced = await Promise.race([
          hookPromise.then((hookResult) => ({ kind: 'done' as const, hookResult })),
          new Promise<{ kind: 'deferred' }>((resolve) => {
            deadlineTimer = setTimeout(() => resolve({ kind: 'deferred' }), WEBHOOK_HOOK_ACK_DEADLINE_MS);
          }),
        ]);
        if (deadlineTimer) {
          clearTimeout(deadlineTimer);
        }

        if (raced.kind === 'done') {
          if (raced.hookResult.pipelineRunId) {
            outcome.result.pipelineRunId = raced.hookResult.pipelineRunId;
          }
          if (raced.hookResult.pipelineStatus) {
            outcome.result.pipelineStatus = raced.hookResult.pipelineStatus;
          }
          outcome.result.processingMode = 'async_worker';
        } else {
          outcome.result.status = 'accepted';
          outcome.result.processingMode = 'async_deferred';
        }
      }
    }

    const ackLatencyMs =
      Math.round((Number(process.hrtime.bigint() - startedAt) / 1_000_000) * 100) / 100;
    outcome.result.ackLatencyMs = ackLatencyMs;
    outcome.result.ackSlaMs = WEBHOOK_ACK_SLA_MS;
    outcome.result.withinSla = ackLatencyMs <= WEBHOOK_ACK_SLA_MS;
    this.metrics?.recordWebhookAck(ackLatencyMs);

    return outcome.result;
  }
}
