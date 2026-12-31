import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { assertValidOrganizationId, isOrganizationRole, type OrganizationRole } from '../../common/rbac';
import { generateSessionToken, hashSessionToken } from '../../auth';
import { acceptInvitationTokenSchema, createInvitationSchema } from '../organizations.schemas';
import { OrganizationsService } from '../organizations.service';
import type {
  AcceptInvitationResponse,
  CreateInvitationResponse,
  InvitationStatus,
  InvitationSummary,
  InvitationsListResponse,
} from '../organizations.types';

interface InvitationRow {
  id: string;
  organization_id: string;
  organization_name?: string;
  organization_slug?: string;
  email: string;
  role: string;
  status: string;
  invited_by: string | null;
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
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

function toInvitationStatus(raw: string, expiresAt: Date | string): InvitationStatus {
  if (raw === 'accepted' || raw === 'revoked' || raw === 'expired') {
    return raw;
  }
  const expMs = new Date(expiresAt).getTime();
  if (Number.isFinite(expMs) && expMs <= Date.now()) {
    return 'expired';
  }
  return 'pending';
}

function toInvitationSummary(row: InvitationRow): InvitationSummary {
  const role: OrganizationRole = isOrganizationRole(row.role) ? row.role : 'viewer';
  return {
    invitationId: row.id,
    id: row.id,
    organizationId: row.organization_id,
    ...(row.organization_name ? { organizationName: row.organization_name } : {}),
    ...(row.organization_slug ? { organizationSlug: row.organization_slug } : {}),
    email: row.email,
    role,
    status: toInvitationStatus(row.status, row.expires_at),
    invitedBy: row.invited_by,
    expiresAt: toIsoString(row.expires_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly organizationsService: OrganizationsService,
  ) {}

  private getSecret(): string {
    return this.config.get('SESSION_SECRET', { infer: true });
  }

  async createInvitation(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<CreateInvitationResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
      { requireAdmin: true },
    );

    const parsed = createInvitationSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid invitation payload',
        errors: details,
      });
    }

    const { email, role, expiresInHours } = parsed.data;
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken, this.getSecret());
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

    try {
      const row = await this.database.withTransaction(async (client) => {
        const existingMember = await client.query<{ id: string }>(
          `SELECT om.id
           FROM organization_members om
           INNER JOIN users u ON u.id = om.user_id
           WHERE om.organization_id = $1
             AND LOWER(u.email) = LOWER($2)
           LIMIT 1`,
          [organizationId, email],
        );
        if (existingMember.rows.length > 0) {
          throw new ConflictException('This user is already a member of the organization');
        }

        await client.query(
          `UPDATE invitations
           SET status = 'expired'
           WHERE organization_id = $1
             AND LOWER(email) = LOWER($2)
             AND status = 'pending'
             AND expires_at <= NOW()`,
          [organizationId, email],
        );

        const activeInvite = await client.query<{ id: string }>(
          `SELECT id
           FROM invitations
           WHERE organization_id = $1
             AND LOWER(email) = LOWER($2)
             AND status = 'pending'
             AND expires_at > NOW()
           LIMIT 1`,
          [organizationId, email],
        );
        if (activeInvite.rows.length > 0) {
          throw new ConflictException(
            'A pending invitation already exists for this email address',
          );
        }

        const inserted = await client.query<InvitationRow>(
          `INSERT INTO invitations (organization_id, email, role, status, token_hash, invited_by, expires_at)
           VALUES ($1, $2, $3, 'pending', $4, $5, $6)
           RETURNING id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at`,
          [organizationId, email, role, tokenHash, actorUserId, expiresAt.toISOString()],
        );
        return inserted.rows[0];
      });

      return {
        ...toInvitationSummary(row),
        token: rawToken,
      };
    } catch (err) {
      if (err instanceof ConflictException) {
        throw err;
      }
      if (isUniqueViolation(err)) {
        throw new ConflictException(
          'A pending invitation already exists for this email address',
        );
      }
      throw err;
    }
  }

  async listOrganizationInvitations(
    actorUserId: string,
    rawOrgId: string,
  ): Promise<InvitationsListResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );

    await this.database.query(
      `UPDATE invitations
       SET status = 'expired'
       WHERE organization_id = $1
         AND status = 'pending'
         AND expires_at <= NOW()`,
      [organizationId],
    );

    const res = await this.database.query<InvitationRow>(
      `SELECT id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at
       FROM invitations
       WHERE organization_id = $1
       ORDER BY created_at DESC`,
      [organizationId],
    );

    return {
      invitations: res.rows.map(toInvitationSummary),
    };
  }

  async listUserPendingInvitations(userEmail: string): Promise<InvitationsListResponse> {
    await this.database.query(
      `UPDATE invitations
       SET status = 'expired'
       WHERE LOWER(email) = LOWER($1)
         AND status = 'pending'
         AND expires_at <= NOW()`,
      [userEmail],
    );

    const res = await this.database.query<InvitationRow>(
      `SELECT
         i.id,
         i.organization_id,
         o.name AS organization_name,
         o.slug AS organization_slug,
         i.email,
         i.role,
         i.status,
         i.invited_by,
         i.expires_at,
         i.created_at,
         i.updated_at
       FROM invitations i
       INNER JOIN organizations o ON o.id = i.organization_id
       WHERE LOWER(i.email) = LOWER($1)
         AND i.status = 'pending'
         AND i.expires_at > NOW()
       ORDER BY i.created_at DESC`,
      [userEmail],
    );

    return {
      invitations: res.rows.map(toInvitationSummary),
    };
  }

  async revokeInvitation(
    actorUserId: string,
    rawOrgId: string,
    rawInvitationId: string,
  ): Promise<InvitationSummary> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
      { requireAdmin: true },
    );
    const invitationId = assertValidOrganizationId(rawInvitationId);

    const row = await this.database.withTransaction(async (client) => {
      const existing = await client.query<InvitationRow>(
        `SELECT id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at
         FROM invitations
         WHERE id = $1 AND organization_id = $2
         LIMIT 1`,
        [invitationId, organizationId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundException('Invitation not found');
      }

      const currentStatus = toInvitationStatus(existing.rows[0].status, existing.rows[0].expires_at);
      if (currentStatus !== 'pending') {
        throw new ConflictException(`Cannot revoke an invitation with status '${currentStatus}'`);
      }

      const updated = await client.query<InvitationRow>(
        `UPDATE invitations
         SET status = 'revoked'
         WHERE id = $1 AND organization_id = $2
         RETURNING id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at`,
        [invitationId, organizationId],
      );
      return updated.rows[0];
    });

    return toInvitationSummary(row);
  }

  private async acceptInvitationRow(
    user: { id: string; email: string },
    whereClause: 'token_hash' | 'id',
    lookupValue: string,
  ): Promise<AcceptInvitationResponse> {
    return this.database.withTransaction(async (client) => {
      const queryText =
        whereClause === 'token_hash'
          ? `SELECT
               i.id,
               i.organization_id,
               o.name AS organization_name,
               o.slug AS organization_slug,
               i.email,
               i.role,
               i.status,
               i.invited_by,
               i.expires_at,
               i.created_at,
               i.updated_at
             FROM invitations i
             INNER JOIN organizations o ON o.id = i.organization_id
             WHERE i.token_hash = $1
             LIMIT 1`
          : `SELECT
               i.id,
               i.organization_id,
               o.name AS organization_name,
               o.slug AS organization_slug,
               i.email,
               i.role,
               i.status,
               i.invited_by,
               i.expires_at,
               i.created_at,
               i.updated_at
             FROM invitations i
             INNER JOIN organizations o ON o.id = i.organization_id
             WHERE i.id = $1
             LIMIT 1`;

      const res = await client.query<InvitationRow>(queryText, [lookupValue]);
      const invite = res.rows[0];
      if (!invite) {
        throw new NotFoundException('Invitation not found');
      }

      if (invite.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
        throw new ForbiddenException('This invitation was sent to a different email address');
      }

      if (invite.status === 'revoked') {
        throw new GoneException('This invitation has been revoked');
      }
      if (invite.status === 'accepted') {
        throw new ConflictException('This invitation has already been accepted');
      }

      const expMs = new Date(invite.expires_at).getTime();
      if (invite.status === 'expired' || (Number.isFinite(expMs) && expMs <= Date.now())) {
        if (invite.status === 'pending') {
          await client.query(`UPDATE invitations SET status = 'expired' WHERE id = $1`, [
            invite.id,
          ]);
        }
        throw new GoneException('This invitation has expired');
      }

      const role: OrganizationRole = isOrganizationRole(invite.role) ? invite.role : 'viewer';

      const existingMembership = await client.query<{ id: string }>(
        `SELECT id FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1`,
        [invite.organization_id, user.id],
      );
      if (existingMembership.rows.length > 0) {
        await client.query(`UPDATE invitations SET status = 'accepted' WHERE id = $1`, [invite.id]);
        throw new ConflictException('You are already a member of this organization');
      }

      await client.query(
        `INSERT INTO organization_members (organization_id, user_id, role)
         VALUES ($1, $2, $3)`,
        [invite.organization_id, user.id, role],
      );

      await client.query(`UPDATE invitations SET status = 'accepted' WHERE id = $1`, [invite.id]);

      return {
        invitationId: invite.id,
        organizationId: invite.organization_id,
        organizationName: invite.organization_name ?? '',
        organizationSlug: invite.organization_slug ?? '',
        role,
        status: 'accepted',
      };
    });
  }

  async acceptByToken(
    user: { id: string; email: string },
    rawInput: unknown,
  ): Promise<AcceptInvitationResponse> {
    const parsed = acceptInvitationTokenSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invitation token is required',
        errors: details,
      });
    }

    const tokenHash = hashSessionToken(parsed.data.token, this.getSecret());
    return this.acceptInvitationRow(user, 'token_hash', tokenHash);
  }

  async acceptById(
    user: { id: string; email: string },
    rawInvitationId: string,
  ): Promise<AcceptInvitationResponse> {
    const invitationId = assertValidOrganizationId(rawInvitationId);
    return this.acceptInvitationRow(user, 'id', invitationId);
  }
}
