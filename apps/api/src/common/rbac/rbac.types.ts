import type { AuthenticatedRequest } from '../../auth';
import type { OrganizationRole } from './rbac.constants';

export type OrganizationIdSource = 'header' | 'param' | 'query' | 'body';

export interface OrganizationMembership {
  membershipId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  userId: string;
  role: OrganizationRole;
  createdAt: string;
}

export interface OrganizationContext {
  membershipId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  userId: string;
  role: OrganizationRole;
  source: OrganizationIdSource;
}

export interface OrganizationScopedRequest extends AuthenticatedRequest {
  organizationContext?: OrganizationContext;
  organizationId?: string;
}

export interface OrganizationMembershipRow {
  membership_id: string;
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  user_id: string;
  role: string;
  created_at: Date | string;
}

export interface ExtractedOrganizationId {
  organizationId: string;
  source: OrganizationIdSource;
}

export interface RbacStatusPayload {
  status: 'ok';
  roles: readonly OrganizationRole[];
  roleLabels: Record<OrganizationRole, string>;
  organizationHeader: string;
  tenantIsolationEnforced: true;
}

export interface RbacRolesResponse extends RbacStatusPayload {
  roleHierarchy: Record<OrganizationRole, number>;
  roleDescriptions: Record<OrganizationRole, string>;
}

export interface RbacMembershipsResponse {
  memberships: OrganizationMembership[];
}

export interface RbacContextResponse {
  allowed: true;
  organizationContext: OrganizationContext;
}
