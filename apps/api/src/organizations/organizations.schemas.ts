import { z } from 'zod';
import { ORGANIZATION_ROLES, type OrganizationRole } from '../common/rbac';
import type { PlanCatalogEntry } from './organizations.types';

export const SUBSCRIPTION_PLANS = ['free', 'startup', 'agency', 'enterprise'] as const;
export const SUBSCRIPTION_STATUSES = ['active', 'past_due', 'cancelled'] as const;

export const PLAN_CATALOG: readonly PlanCatalogEntry[] = [
  {
    id: 'free',
    name: 'Free',
    description: 'For individuals exploring autonomous test generation.',
    monthlyPriceUsd: 0,
    includedSeats: 3,
    includedMinutes: 100,
  },
  {
    id: 'startup',
    name: 'Startup',
    description: 'For growing engineering teams shipping daily.',
    monthlyPriceUsd: 49,
    includedSeats: 15,
    includedMinutes: 1500,
  },
  {
    id: 'agency',
    name: 'Agency',
    description: 'Multi-repo quality gates for agencies and mid-size orgs.',
    monthlyPriceUsd: 199,
    includedSeats: 50,
    includedMinutes: 6000,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    description: 'Custom capacity, SSO, and dedicated worker pools.',
    monthlyPriceUsd: null,
    includedSeats: null,
    includedMinutes: null,
  },
] as const;

export function normalizeRoleInput(raw: unknown): OrganizationRole | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if ((ORGANIZATION_ROLES as readonly string[]).includes(normalized)) {
    return normalized as OrganizationRole;
  }
  return null;
}

export function slugifyOrganizationName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return base || 'org';
}

export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(120, 'Organization name must be 120 characters or fewer'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Organization slug must be at least 2 characters')
    .max(63, 'Organization slug must be 63 characters or fewer')
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
});

export const roleFieldSchema = z.preprocess(
  (value) => normalizeRoleInput(value) ?? value,
  z.enum(ORGANIZATION_ROLES, {
    message: 'Role must be one of: admin, developer, qa_engineer, viewer',
  }),
);

export const updateMemberRoleSchema = z.object({
  role: roleFieldSchema,
});

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email('A valid email address is required').max(255),
  role: roleFieldSchema,
  expiresInHours: z.coerce.number().int().min(1).max(720).default(168),
});

export const acceptInvitationTokenSchema = z.object({
  token: z.string().trim().min(10, 'Invitation token is required'),
});

export const updateSubscriptionSchema = z.object({
  plan: z.enum(SUBSCRIPTION_PLANS, {
    message: 'Plan must be one of: free, startup, agency, enterprise',
  }),
  status: z.preprocess(
    (value) => (value === 'canceled' ? 'cancelled' : value),
    z.enum(SUBSCRIPTION_STATUSES).default('active'),
  ),
  billingEmail: z.string().trim().toLowerCase().email('Valid billing email required').optional(),
  billingContactName: z.string().trim().min(1).max(120).optional(),
});
