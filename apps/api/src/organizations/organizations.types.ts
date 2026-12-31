import type { OrganizationRole } from '../common/rbac';

export interface OrganizationSummary {
  orgId: string;
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
  plan: SubscriptionPlan;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationListResponse {
  organizations: OrganizationSummary[];
}

export interface OrganizationMemberSummary {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: OrganizationRole;
  avatarUrl: string | null;
  githubConnected: boolean;
  joinedAt: string;
}

export interface OrganizationMembersResponse {
  organizationId: string;
  members: OrganizationMemberSummary[];
}

export interface UpdateMemberRoleResponse {
  orgId: string;
  organizationId: string;
  userId: string;
  role: OrganizationRole;
}

export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export interface InvitationSummary {
  invitationId: string;
  id: string;
  organizationId: string;
  organizationName?: string;
  organizationSlug?: string;
  email: string;
  role: OrganizationRole;
  status: InvitationStatus;
  invitedBy: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvitationResponse extends InvitationSummary {
  token: string;
}

export interface InvitationsListResponse {
  invitations: InvitationSummary[];
}

export interface AcceptInvitationResponse {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: OrganizationRole;
  status: 'accepted';
}

export type SubscriptionPlan = 'free' | 'startup' | 'agency' | 'enterprise';
export type SubscriptionStatus = 'active' | 'past_due' | 'cancelled';

export interface PlanCatalogEntry {
  id: SubscriptionPlan;
  name: string;
  description: string;
  monthlyPriceUsd: number | null;
  includedSeats: number | null;
  includedMinutes: number | null;
}

export interface SubscriptionResponse {
  organizationId: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  billingDetails: Record<string, unknown>;
  availablePlans: readonly PlanCatalogEntry[];
  createdAt: string | null;
  updatedAt: string | null;
}
