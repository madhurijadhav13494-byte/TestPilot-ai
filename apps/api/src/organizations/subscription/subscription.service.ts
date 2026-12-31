import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/database';
import { PLAN_CATALOG, updateSubscriptionSchema } from '../organizations.schemas';
import { OrganizationsService } from '../organizations.service';
import type {
  SubscriptionPlan,
  SubscriptionResponse,
  SubscriptionStatus,
} from '../organizations.types';

interface SubscriptionRow {
  organization_id: string;
  plan: string;
  status: string;
  billing_details: Record<string, unknown> | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function normalizePlan(value: string): SubscriptionPlan {
  if (value === 'startup' || value === 'agency' || value === 'enterprise') {
    return value;
  }
  return 'free';
}

function normalizeStatus(value: string): SubscriptionStatus {
  if (value === 'past_due' || value === 'cancelled') {
    return value;
  }
  return 'active';
}

@Injectable()
export class SubscriptionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async getSubscription(actorUserId: string, rawOrgId: string): Promise<SubscriptionResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );

    const res = await this.database.query<SubscriptionRow>(
      `SELECT organization_id, plan, status, billing_details, created_at, updated_at
       FROM subscriptions
       WHERE organization_id = $1
       LIMIT 1`,
      [organizationId],
    );

    const row = res.rows[0];
    if (!row) {
      return {
        organizationId,
        plan: 'free',
        status: 'active',
        billingDetails: {},
        availablePlans: PLAN_CATALOG,
        createdAt: null,
        updatedAt: null,
      };
    }

    return {
      organizationId: row.organization_id,
      plan: normalizePlan(row.plan),
      status: normalizeStatus(row.status),
      billingDetails: row.billing_details ?? {},
      availablePlans: PLAN_CATALOG,
      createdAt: toIsoString(row.created_at),
      updatedAt: toIsoString(row.updated_at),
    };
  }

  async updateSubscription(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<SubscriptionResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
      { requireAdmin: true },
    );

    const parsed = updateSubscriptionSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid subscription payload',
        errors: details,
      });
    }

    const { plan, status, billingEmail, billingContactName } = parsed.data;
    const billingDetails: Record<string, unknown> = {
      ...(billingEmail ? { billingEmail } : {}),
      ...(billingContactName ? { billingContactName } : {}),
      updatedBy: actorUserId,
    };

    const res = await this.database.query<SubscriptionRow>(
      `INSERT INTO subscriptions (organization_id, plan, status, billing_details)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (organization_id)
       DO UPDATE SET
         plan = EXCLUDED.plan,
         status = EXCLUDED.status,
         billing_details = subscriptions.billing_details || EXCLUDED.billing_details
       RETURNING organization_id, plan, status, billing_details, created_at, updated_at`,
      [organizationId, plan, status, JSON.stringify(billingDetails)],
    );

    const row = res.rows[0];
    return {
      organizationId: row.organization_id,
      plan: normalizePlan(row.plan),
      status: normalizeStatus(row.status),
      billingDetails: row.billing_details ?? {},
      availablePlans: PLAN_CATALOG,
      createdAt: toIsoString(row.created_at),
      updatedAt: toIsoString(row.updated_at),
    };
  }
}
