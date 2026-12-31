import { createHmac, randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../common/config';
import { DatabaseService } from '../common/database';
import { OrganizationsService } from '../organizations';
import { GITHUB_OAUTH_MIN_SCOPES } from './github-permissions';
import { registerInstallationSchema } from './github.schemas';
import type {
  GithubAccountType,
  GithubInstallationsListResponse,
  GithubInstallationStatus,
  GithubInstallationSummary,
  GithubInstallFlowResponse,
} from './github.types';

interface InstallationRow {
  id: string;
  organization_id: string;
  github_installation_id: string;
  account_login: string;
  account_type: string;
  status: string;
  installed_by: string | null;
  permissions: Record<string, unknown> | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const INSTALL_STATE_TTL_MS = 10 * 60 * 1000;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function normalizeAccountType(value: string): GithubAccountType {
  return value === 'User' ? 'User' : 'Organization';
}

function normalizeStatus(value: string): GithubInstallationStatus {
  if (value === 'pending' || value === 'suspended' || value === 'removed') {
    return value;
  }
  return 'active';
}

function toInstallationSummary(row: InstallationRow): GithubInstallationSummary {
  return {
    id: row.id,
    installationId: row.id,
    organizationId: row.organization_id,
    githubInstallationId: row.github_installation_id,
    accountLogin: row.account_login,
    accountType: normalizeAccountType(row.account_type),
    status: normalizeStatus(row.status),
    installedBy: row.installed_by,
    permissions: row.permissions ?? {},
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

@Injectable()
export class GithubInstallationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly organizationsService: OrganizationsService,
  ) {}

  private signState(userId: string, organizationId: string | null): string {
    const secret = this.config.get('SESSION_SECRET', { infer: true });
    const payload = Buffer.from(
      JSON.stringify({
        userId,
        organizationId,
        nonce: randomBytes(12).toString('base64url'),
        exp: Date.now() + INSTALL_STATE_TTL_MS,
      }),
      'utf8',
    ).toString('base64url');
    const sig = createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  async getInstallFlow(
    actorUserId: string,
    options: { orgId?: string; callbackUrl?: string } = {},
  ): Promise<GithubInstallFlowResponse> {
    let resolvedOrgId: string | null = null;
    let installations: GithubInstallationSummary[] = [];

    if (options.orgId && options.orgId.trim().length > 0) {
      const membership = await this.organizationsService.requireMembershipOrNotFound(
        actorUserId,
        options.orgId.trim(),
      );
      resolvedOrgId = membership.organizationId;
      installations = await this.fetchInstallationsForOrg(resolvedOrgId);
    }

    const appSlug = this.config.get('GITHUB_APP_SLUG', { infer: true });
    const clientId = this.config.get('GITHUB_CLIENT_ID', { infer: true });
    const apiPrefix = this.config.get('API_PREFIX', { infer: true }) || 'api/v1';
    const callbackUrl = options.callbackUrl || `/${apiPrefix}/installations/github`;
    const state = this.signState(actorUserId, resolvedOrgId);

    if (appSlug) {
      const params = new URLSearchParams({ state });
      return {
        configured: true,
        mode: 'github_app',
        organizationId: resolvedOrgId,
        installUrl: `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new?${params.toString()}`,
        callbackUrl,
        state,
        installations,
        message: 'GitHub App installation flow is ready.',
      };
    }

    if (clientId) {
      const params = new URLSearchParams({
        client_id: clientId,
        scope: GITHUB_OAUTH_MIN_SCOPES.join(' '),
        state,
      });
      return {
        configured: true,
        mode: 'oauth',
        organizationId: resolvedOrgId,
        installUrl: `https://github.com/login/oauth/authorize?${params.toString()}`,
        callbackUrl,
        state,
        installations,
        message: 'GitHub OAuth installation flow is ready.',
      };
    }

    return {
      configured: false,
      mode: 'unconfigured',
      organizationId: resolvedOrgId,
      installUrl: null,
      callbackUrl,
      state,
      installations,
      message:
        'GitHub App credentials are not configured. Set GITHUB_APP_SLUG or GITHUB_CLIENT_ID, or register an installation manually.',
    };
  }

  async listInstallations(
    actorUserId: string,
    rawOrgId: string,
  ): Promise<GithubInstallationsListResponse> {
    const { organizationId } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    const installations = await this.fetchInstallationsForOrg(organizationId);
    return { organizationId, installations };
  }

  async registerInstallation(
    actorUserId: string,
    rawOrgId: string,
    rawInput: unknown,
  ): Promise<GithubInstallationSummary> {
    const { organizationId, role } = await this.organizationsService.requireMembershipOrNotFound(
      actorUserId,
      rawOrgId,
    );
    if (role !== 'admin' && role !== 'developer') {
      throw new ForbiddenException(
        'Only organization admins or developers can register GitHub installations',
      );
    }

    const parsed = registerInstallationSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid GitHub installation payload',
        errors: details,
      });
    }

    const { githubInstallationId, accountLogin, accountType, status, permissions } = parsed.data;

    const res = await this.database.query<InstallationRow>(
      `INSERT INTO github_installations (
         organization_id,
         github_installation_id,
         account_login,
         account_type,
         status,
         installed_by,
         permissions
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (organization_id, github_installation_id)
       DO UPDATE SET
         account_login = EXCLUDED.account_login,
         account_type = EXCLUDED.account_type,
         status = EXCLUDED.status,
         permissions = EXCLUDED.permissions
       RETURNING id, organization_id, github_installation_id, account_login, account_type,
                 status, installed_by, permissions, created_at, updated_at`,
      [
        organizationId,
        githubInstallationId,
        accountLogin,
        accountType,
        status,
        actorUserId,
        JSON.stringify(permissions ?? {}),
      ],
    );

    return toInstallationSummary(res.rows[0]);
  }

  private async fetchInstallationsForOrg(
    organizationId: string,
  ): Promise<GithubInstallationSummary[]> {
    const res = await this.database.query<InstallationRow>(
      `SELECT id, organization_id, github_installation_id, account_login, account_type,
              status, installed_by, permissions, created_at, updated_at
       FROM github_installations
       WHERE organization_id = $1
       ORDER BY created_at DESC`,
      [organizationId],
    );
    return res.rows.map(toInstallationSummary);
  }
}
