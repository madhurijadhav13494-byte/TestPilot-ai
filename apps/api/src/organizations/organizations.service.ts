import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../common/database';
import {
  assertValidOrganizationId,
  isOrganizationRole,
  type OrganizationRole,
} from '../common/rbac';
import {
  createOrganizationSchema,
  slugifyOrganizationName,
  updateMemberRoleSchema,
} from './organizations.schemas';
import type {
  OrganizationListResponse,
  OrganizationMemberSummary,
  OrganizationMembersResponse,
  OrganizationSummary,
  SubscriptionPlan,
  UpdateMemberRoleResponse,
} from './organizations.types';

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  role: string;
  plan?: string | null;
  member_count?: string | number | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MemberRow {
  membership_id: string;
  user_id: string;
  name: string;
  email: string;
  role: string;
  avatar_url: string | null;
  github_id: string | null;
  created_at: Date | string;
}

const PG_UNIQUE_VIOLATION = '23505';

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}

function toOrganizationSummary(row: OrgRow): OrganizationSummary {
  const role: OrganizationRole = isOrganizationRole(row.role) ? row.role : 'viewer';
  const rawPlan = row.plan ?? 'free';
  const plan: SubscriptionPlan =
    rawPlan === 'startup' || rawPlan === 'agency' || rawPlan === 'enterprise' ? rawPlan : 'free';
  return {
    orgId: row.id,
    id: row.id,
    name: row.name,
    slug: row.slug,
    role,
    plan,
    memberCount: Number(row.member_count ?? 1),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function toMemberSummary(row: MemberRow): OrganizationMemberSummary {
  const role: OrganizationRole = isOrganizationRole(row.role) ? row.role : 'viewer';
  return {
    membershipId: row.membership_id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    role,
    avatarUrl: row.avatar_url ?? null,
    githubConnected: Boolean(row.github_id),
    joinedAt: toIsoString(row.created_at),
  };
}

@Injectable()
export class OrganizationsService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Resolves caller membership for tenant-scoped routes.
   * Returns 404 (not 403) when the caller is not a member or the org does not exist
   * so foreign organization IDs are never leaked (FR-003 / T028).
   */
  async requireMembershipOrNotFound(
    userId: string,
    rawOrgId: string,
    options: { requireAdmin?: boolean } = {},
  ): Promise<{ organizationId: string; role: OrganizationRole }> {
    const organizationId = assertValidOrganizationId(rawOrgId);
    const res = await this.database.query<{ role: string }>(
      `SELECT om.role
       FROM organization_members om
       INNER JOIN organizations o ON o.id = om.organization_id
       WHERE om.organization_id = $1
         AND om.user_id = $2
       LIMIT 1`,
      [organizationId, userId],
    );

    const row = res.rows[0];
    if (!row || !isOrganizationRole(row.role)) {
      throw new NotFoundException('Organization not found');
    }

    if (options.requireAdmin && row.role !== 'admin') {
      throw new ForbiddenException('Admin role is required for this action');
    }

    return { organizationId, role: row.role };
  }

  async createOrganization(userId: string, rawInput: unknown): Promise<OrganizationSummary> {
    const parsed = createOrganizationSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid organization details',
        errors: details,
      });
    }

    const { name } = parsed.data;
    const explicitSlug = parsed.data.slug;
    const baseSlug = explicitSlug ?? slugifyOrganizationName(name);

    try {
      const row = await this.database.withTransaction(async (client) => {
        let slug = baseSlug;
        if (!explicitSlug) {
          const existing = await client.query<{ slug: string }>(
            'SELECT slug FROM organizations WHERE LOWER(slug) = LOWER($1) LIMIT 1',
            [slug],
          );
          if (existing.rows.length > 0) {
            const suffix = Math.random().toString(36).slice(2, 7);
            slug = `${baseSlug.slice(0, 56)}-${suffix}`;
          }
        }

        const insertedOrg = await client.query<{
          id: string;
          name: string;
          slug: string;
          created_at: Date | string;
          updated_at: Date | string;
        }>(
          `INSERT INTO organizations (name, slug)
           VALUES ($1, $2)
           RETURNING id, name, slug, created_at, updated_at`,
          [name, slug],
        );
        const org = insertedOrg.rows[0];

        await client.query(
          `INSERT INTO organization_members (organization_id, user_id, role)
           VALUES ($1, $2, 'admin')`,
          [org.id, userId],
        );

        await client.query(
          `INSERT INTO subscriptions (organization_id, plan, status)
           VALUES ($1, 'free', 'active')
           ON CONFLICT (organization_id) DO NOTHING`,
          [org.id],
        );

        return {
          ...org,
          role: 'admin',
          plan: 'free',
          member_count: 1,
        } as OrgRow;
      });

      return toOrganizationSummary(row);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('An organization with this slug already exists');
      }
      throw err;
    }
  }

  async listOrganizations(userId: string): Promise<OrganizationListResponse> {
    const res = await this.database.query<OrgRow>(
      `SELECT
         o.id,
         o.name,
         o.slug,
         om.role,
         COALESCE(s.plan, 'free') AS plan,
         (
           SELECT COUNT(*)::int
           FROM organization_members om2
           WHERE om2.organization_id = o.id
         ) AS member_count,
         o.created_at,
         o.updated_at
       FROM organization_members om
       INNER JOIN organizations o ON o.id = om.organization_id
       LEFT JOIN subscriptions s ON s.organization_id = o.id
       WHERE om.user_id = $1
       ORDER BY o.created_at ASC, o.name ASC`,
      [userId],
    );

    return {
      organizations: res.rows.map(toOrganizationSummary),
    };
  }

  async getOrganization(userId: string, rawOrgId: string): Promise<OrganizationSummary> {
    const { organizationId } = await this.requireMembershipOrNotFound(userId, rawOrgId);
    const res = await this.database.query<OrgRow>(
      `SELECT
         o.id,
         o.name,
         o.slug,
         om.role,
         COALESCE(s.plan, 'free') AS plan,
         (
           SELECT COUNT(*)::int
           FROM organization_members om2
           WHERE om2.organization_id = o.id
         ) AS member_count,
         o.created_at,
         o.updated_at
       FROM organizations o
       INNER JOIN organization_members om
         ON om.organization_id = o.id AND om.user_id = $2
       LEFT JOIN subscriptions s ON s.organization_id = o.id
       WHERE o.id = $1
       LIMIT 1`,
      [organizationId, userId],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Organization not found');
    }
    return toOrganizationSummary(row);
  }

  async listMembers(userId: string, rawOrgId: string): Promise<OrganizationMembersResponse> {
    const { organizationId } = await this.requireMembershipOrNotFound(userId, rawOrgId);
    const res = await this.database.query<MemberRow>(
      `SELECT
         om.id AS membership_id,
         u.id AS user_id,
         u.name,
         u.email,
         om.role,
         u.avatar_url,
         u.github_id,
         om.created_at
       FROM organization_members om
       INNER JOIN users u ON u.id = om.user_id
       WHERE om.organization_id = $1
       ORDER BY
         CASE om.role
           WHEN 'admin' THEN 1
           WHEN 'developer' THEN 2
           WHEN 'qa_engineer' THEN 3
           ELSE 4
         END,
         om.created_at ASC`,
      [organizationId],
    );

    return {
      organizationId,
      members: res.rows.map(toMemberSummary),
    };
  }

  async updateMemberRole(
    actorUserId: string,
    rawOrgId: string,
    targetUserId: string,
    rawInput: unknown,
  ): Promise<UpdateMemberRoleResponse> {
    const { organizationId } = await this.requireMembershipOrNotFound(actorUserId, rawOrgId, {
      requireAdmin: true,
    });
    const validTargetUserId = assertValidOrganizationId(targetUserId);

    const parsed = updateMemberRoleSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid role update payload',
        errors: details,
      });
    }

    const nextRole = parsed.data.role;

    const updatedRole = await this.database.withTransaction(async (client) => {
      const existing = await client.query<{ role: string }>(
        `SELECT role FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1`,
        [organizationId, validTargetUserId],
      );

      if (existing.rows.length === 0) {
        throw new NotFoundException('Organization member not found');
      }

      const currentRole = existing.rows[0].role;
      if (currentRole === 'admin' && nextRole !== 'admin') {
        const admins = await client.query<{ count: string | number }>(
          `SELECT COUNT(*)::int AS count
           FROM organization_members
           WHERE organization_id = $1 AND role = 'admin'`,
          [organizationId],
        );
        if (Number(admins.rows[0]?.count ?? 0) <= 1) {
          throw new ConflictException('Cannot demote the last remaining organization admin');
        }
      }

      const updated = await client.query<{ role: string }>(
        `UPDATE organization_members
         SET role = $3
         WHERE organization_id = $1 AND user_id = $2
         RETURNING role`,
        [organizationId, validTargetUserId, nextRole],
      );

      return updated.rows[0].role as OrganizationRole;
    });

    return {
      orgId: organizationId,
      organizationId,
      userId: validTargetUserId,
      role: updatedRole,
    };
  }

  async removeMember(
    actorUserId: string,
    rawOrgId: string,
    targetUserId: string,
  ): Promise<void> {
    const { organizationId, role } = await this.requireMembershipOrNotFound(actorUserId, rawOrgId);
    const validTargetUserId = assertValidOrganizationId(targetUserId);

    if (role !== 'admin' && actorUserId !== validTargetUserId) {
      throw new ForbiddenException('Admin role is required to remove another member');
    }

    await this.database.withTransaction(async (client) => {
      const existing = await client.query<{ role: string }>(
        `SELECT role FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1`,
        [organizationId, validTargetUserId],
      );

      if (existing.rows.length === 0) {
        throw new NotFoundException('Organization member not found');
      }

      if (existing.rows[0].role === 'admin') {
        const admins = await client.query<{ count: string | number }>(
          `SELECT COUNT(*)::int AS count
           FROM organization_members
           WHERE organization_id = $1 AND role = 'admin'`,
          [organizationId],
        );
        if (Number(admins.rows[0]?.count ?? 0) <= 1) {
          throw new ConflictException('Cannot remove the last remaining organization admin');
        }
      }

      await client.query(
        `DELETE FROM organization_members
         WHERE organization_id = $1 AND user_id = $2`,
        [organizationId, validTargetUserId],
      );
    });
  }
}
