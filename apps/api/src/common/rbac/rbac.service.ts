import { ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database';
import { assertValidOrganizationId } from './organization-context';
import {
  hasAnyRole,
  isOrganizationRole,
  ORGANIZATION_ID_HEADER,
  ORGANIZATION_ROLES,
  OrganizationRole,
  ROLE_DESCRIPTIONS,
  ROLE_HIERARCHY,
  ROLE_LABELS,
} from './rbac.constants';
import type {
  OrganizationContext,
  OrganizationIdSource,
  OrganizationMembership,
  OrganizationMembershipRow,
  RbacRolesResponse,
  RbacStatusPayload,
} from './rbac.types';

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toMembership(row: OrganizationMembershipRow): OrganizationMembership {
  if (!isOrganizationRole(row.role)) {
    throw new ForbiddenException(`Invalid organization role assigned: ${row.role}`);
  }

  return {
    membershipId: row.membership_id,
    organizationId: row.organization_id,
    organizationName: row.organization_name,
    organizationSlug: row.organization_slug,
    userId: row.user_id,
    role: row.role,
    createdAt: toIsoString(row.created_at),
  };
}

@Injectable()
export class RbacService {
  constructor(private readonly database: DatabaseService) {}

  async getMembership(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationMembership | null> {
    const validOrgId = assertValidOrganizationId(organizationId);
    const result = await this.database.query<OrganizationMembershipRow>(
      `SELECT
         om.id AS membership_id,
         om.organization_id,
         o.name AS organization_name,
         o.slug AS organization_slug,
         om.user_id,
         om.role,
         om.created_at
       FROM organization_members om
       INNER JOIN organizations o ON o.id = om.organization_id
       WHERE om.user_id = $1
         AND om.organization_id = $2
       LIMIT 1`,
      [userId, validOrgId],
    );

    const row = result.rows[0];
    return row ? toMembership(row) : null;
  }

  async listUserOrganizations(userId: string): Promise<OrganizationMembership[]> {
    const result = await this.database.query<OrganizationMembershipRow>(
      `SELECT
         om.id AS membership_id,
         om.organization_id,
         o.name AS organization_name,
         o.slug AS organization_slug,
         om.user_id,
         om.role,
         om.created_at
       FROM organization_members om
       INNER JOIN organizations o ON o.id = om.organization_id
       WHERE om.user_id = $1
       ORDER BY om.created_at ASC, o.name ASC`,
      [userId],
    );

    return result.rows.map((row) => toMembership(row));
  }

  async resolveOrganizationContext(
    userId: string,
    organizationId: string,
    source: OrganizationIdSource = 'header',
  ): Promise<OrganizationContext | null> {
    const membership = await this.getMembership(userId, organizationId);
    if (!membership) {
      return null;
    }

    return {
      membershipId: membership.membershipId,
      organizationId: membership.organizationId,
      organizationName: membership.organizationName,
      organizationSlug: membership.organizationSlug,
      userId: membership.userId,
      role: membership.role,
      source,
    };
  }

  async assertAccess(
    userId: string,
    organizationId: string,
    allowedRoles?: readonly OrganizationRole[],
    source: OrganizationIdSource = 'header',
  ): Promise<OrganizationContext> {
    const context = await this.resolveOrganizationContext(userId, organizationId, source);
    if (!context) {
      throw new ForbiddenException('You do not have access to this organization');
    }

    if (allowedRoles && allowedRoles.length > 0 && !hasAnyRole(context.role, allowedRoles)) {
      throw new ForbiddenException(
        `Insufficient role permissions. Required one of: ${allowedRoles.join(', ')}`,
      );
    }

    return context;
  }

  getStatus(): RbacStatusPayload {
    return {
      status: 'ok',
      roles: ORGANIZATION_ROLES,
      roleLabels: ROLE_LABELS,
      organizationHeader: ORGANIZATION_ID_HEADER,
      tenantIsolationEnforced: true,
    };
  }

  getRolesMetadata(): RbacRolesResponse {
    return {
      ...this.getStatus(),
      roleHierarchy: ROLE_HIERARCHY,
      roleDescriptions: ROLE_DESCRIPTIONS,
    };
  }
}
