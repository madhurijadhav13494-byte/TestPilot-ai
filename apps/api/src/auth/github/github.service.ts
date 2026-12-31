import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../../common/config';
import { DatabaseService } from '../../common/database';
import { PG_UNIQUE_VIOLATION, SESSION_TTL_MS } from '../auth.constants';
import type { PublicUser, UserRow } from '../auth.types';
import { generateSessionToken, hashSessionToken } from '../password.util';
import {
  GITHUB_OAUTH_CLIENT,
  OAUTH_STATE_TTL_MS,
  type GithubCallbackResult,
  type GithubDisconnectResponse,
  type GithubOAuthClient,
  type GithubOAuthMode,
  type GithubOAuthStatePayload,
  type GithubProfile,
  type GithubStatusResponse,
} from './github.types';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails';

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url ?? null,
    githubConnected: Boolean(row.github_id),
    createdAt: toIsoString(row.created_at),
  };
}

function sanitizeRedirectPath(raw: string | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback;
  }
  return trimmed;
}

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}

export class DefaultGithubOAuthClient implements GithubOAuthClient {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  async exchangeCodeForToken(code: string, redirectUri: string): Promise<string> {
    let response: Response;
    try {
      response = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      });
    } catch (err) {
      throw new BadGatewayException(
        `GitHub OAuth token exchange failed: ${err instanceof Error ? err.message : 'network error'}`,
      );
    }

    if (!response.ok) {
      throw new BadGatewayException(`GitHub OAuth token endpoint returned ${response.status}`);
    }

    const body = (await response.json()) as {
      access_token?: unknown;
      error?: unknown;
      error_description?: unknown;
    };

    if (typeof body.access_token !== 'string' || body.access_token.trim().length === 0) {
      const reason =
        typeof body.error_description === 'string'
          ? body.error_description
          : typeof body.error === 'string'
            ? body.error
            : 'missing access token';
      throw new BadGatewayException(`GitHub authorization failed: ${reason}`);
    }

    return body.access_token;
  }

  async fetchUserProfile(accessToken: string): Promise<GithubProfile> {
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'TeatPilot-AI',
    };

    let userRes: Response;
    try {
      userRes = await fetch(GITHUB_USER_URL, { headers });
    } catch (err) {
      throw new BadGatewayException(
        `GitHub profile request failed: ${err instanceof Error ? err.message : 'network error'}`,
      );
    }

    if (!userRes.ok) {
      throw new BadGatewayException(`GitHub profile endpoint returned ${userRes.status}`);
    }

    const userBody = (await userRes.json()) as {
      id?: number | string;
      login?: string;
      name?: string | null;
      email?: string | null;
      avatar_url?: string | null;
    };

    if (userBody.id === undefined || userBody.id === null || !userBody.login) {
      throw new BadGatewayException('GitHub profile response missing required id or login');
    }

    let email =
      typeof userBody.email === 'string' && userBody.email.trim().length > 0
        ? userBody.email.trim().toLowerCase()
        : '';
    let emailVerified = false;

    if (!email) {
      try {
        const emailsRes = await fetch(GITHUB_EMAILS_URL, { headers });
        if (emailsRes.ok) {
          const emails = (await emailsRes.json()) as Array<{
            email?: string;
            primary?: boolean;
            verified?: boolean;
          }>;
          const primaryVerified = emails.find((item) => item.primary && item.verified && item.email);
          const anyVerified = emails.find((item) => item.verified && item.email);
          const selected = primaryVerified ?? anyVerified;
          if (selected?.email) {
            email = selected.email.trim().toLowerCase();
            emailVerified = Boolean(selected.verified);
          }
        }
      } catch {
        // Fall through to missing email check below.
      }
    } else {
      emailVerified = true;
    }

    if (!email) {
      throw new BadGatewayException('GitHub account has no verified email address available');
    }

    return {
      githubId: String(userBody.id),
      login: userBody.login,
      name:
        typeof userBody.name === 'string' && userBody.name.trim().length > 0
          ? userBody.name.trim()
          : userBody.login,
      email,
      emailVerified,
      avatarUrl: typeof userBody.avatar_url === 'string' ? userBody.avatar_url : null,
    };
  }
}

@Injectable()
export class GithubAuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
    @Optional() @Inject(GITHUB_OAUTH_CLIENT) private readonly oauthClient?: GithubOAuthClient,
  ) {}

  private getSessionSecret(): string {
    return this.config.get('SESSION_SECRET', { infer: true });
  }

  private getClientCredentials(): { clientId: string; clientSecret: string } | null {
    const clientId = this.config.get('GITHUB_CLIENT_ID', { infer: true });
    const clientSecret = this.config.get('GITHUB_CLIENT_SECRET', { infer: true });
    if (!clientId || !clientSecret) {
      return null;
    }
    return { clientId, clientSecret };
  }

  isConfigured(): boolean {
    return Boolean(this.oauthClient) || this.getClientCredentials() !== null;
  }

  private resolveClient(): GithubOAuthClient {
    if (this.oauthClient) {
      return this.oauthClient;
    }
    const creds = this.getClientCredentials();
    if (!creds) {
      throw new ServiceUnavailableException(
        'GitHub OAuth is not configured on this server (missing GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET)',
      );
    }
    return new DefaultGithubOAuthClient(creds.clientId, creds.clientSecret);
  }

  signState(payload: GithubOAuthStatePayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = createHmac('sha256', this.getSessionSecret())
      .update(encoded, 'utf8')
      .digest('base64url');
    return `${encoded}.${signature}`;
  }

  verifyState(rawState: string | undefined, cookieState: string | undefined): GithubOAuthStatePayload {
    if (!rawState || !cookieState) {
      throw new BadRequestException('Missing GitHub OAuth state parameter');
    }
    if (!safeEquals(rawState, cookieState)) {
      throw new BadRequestException('GitHub OAuth state mismatch');
    }

    const parts = rawState.split('.');
    if (parts.length !== 2) {
      throw new BadRequestException('Invalid GitHub OAuth state format');
    }
    const [encoded, signature] = parts;
    const expectedSig = createHmac('sha256', this.getSessionSecret())
      .update(encoded, 'utf8')
      .digest('base64url');

    if (!safeEquals(signature, expectedSig)) {
      throw new BadRequestException('Invalid GitHub OAuth state signature');
    }

    let payload: GithubOAuthStatePayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as GithubOAuthStatePayload;
    } catch {
      throw new BadRequestException('Corrupted GitHub OAuth state payload');
    }

    if (
      !payload ||
      typeof payload.exp !== 'number' ||
      payload.exp < Date.now() ||
      (payload.mode !== 'login' && payload.mode !== 'link')
    ) {
      throw new BadRequestException('GitHub OAuth state has expired');
    }

    return payload;
  }

  async getStatus(userId?: string): Promise<GithubStatusResponse> {
    const configured = this.isConfigured();
    if (!userId) {
      return {
        configured,
        connected: false,
        githubId: null,
        avatarUrl: null,
        authorizePath: '/api/v1/auth/github',
      };
    }

    const res = await this.database.query<Pick<UserRow, 'github_id' | 'avatar_url'>>(
      `SELECT github_id, avatar_url FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    const row = res.rows[0];
    return {
      configured,
      connected: Boolean(row?.github_id),
      githubId: row?.github_id ?? null,
      avatarUrl: row?.avatar_url ?? null,
      authorizePath: '/api/v1/auth/github',
    };
  }

  buildAuthorizationRedirect(options: {
    userId?: string;
    redirectTo?: string;
    callbackUrl: string;
  }): { url: string; state: string; mode: GithubOAuthMode } {
    const creds = this.getClientCredentials();
    if (!creds && !this.oauthClient) {
      throw new ServiceUnavailableException(
        'GitHub OAuth is not configured on this server (missing GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET)',
      );
    }

    const mode: GithubOAuthMode = options.userId ? 'link' : 'login';
    const defaultRedirect = mode === 'link' ? '/organizations' : '/';
    const payload: GithubOAuthStatePayload = {
      nonce: randomBytes(16).toString('base64url'),
      mode,
      ...(options.userId ? { userId: options.userId } : {}),
      redirectTo: sanitizeRedirectPath(options.redirectTo, defaultRedirect),
      exp: Date.now() + OAUTH_STATE_TTL_MS,
    };

    const state = this.signState(payload);
    const params = new URLSearchParams({
      client_id: creds?.clientId ?? 'configured-oauth-client',
      redirect_uri: options.callbackUrl,
      scope: 'read:user user:email',
      state,
    });

    return {
      url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}`,
      state,
      mode,
    };
  }

  async handleCallback(input: {
    code?: string;
    state?: string;
    cookieState?: string;
    callbackUrl: string;
  }): Promise<GithubCallbackResult> {
    if (!input.code || input.code.trim().length === 0) {
      throw new BadRequestException('Missing GitHub OAuth authorization code');
    }

    const statePayload = this.verifyState(input.state, input.cookieState);
    const client = this.resolveClient();

    const accessToken = await client.exchangeCodeForToken(input.code.trim(), input.callbackUrl);
    const profile = await client.fetchUserProfile(accessToken);

    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken, this.getSessionSecret());
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    try {
      const outcome = await this.database.withTransaction(async (dbClient) => {
        let userRow: UserRow | undefined;
        let linkedExistingAccount = false;

        if (statePayload.mode === 'link' && statePayload.userId) {
          const conflicting = await dbClient.query<{ id: string }>(
            'SELECT id FROM users WHERE github_id = $1 AND id <> $2 LIMIT 1',
            [profile.githubId, statePayload.userId],
          );
          if (conflicting.rows.length > 0) {
            throw new ConflictException(
              'This GitHub account is already connected to another user',
            );
          }

          const updated = await dbClient.query<UserRow>(
            `UPDATE users
             SET github_id = $1,
                 avatar_url = COALESCE(avatar_url, $2)
             WHERE id = $3
             RETURNING id, email, password_hash, name, github_id, avatar_url, created_at`,
            [profile.githubId, profile.avatarUrl, statePayload.userId],
          );
          if (updated.rows.length === 0) {
            throw new BadRequestException('Target account for GitHub linking no longer exists');
          }
          userRow = updated.rows[0];
          linkedExistingAccount = true;
        } else {
          const byGithub = await dbClient.query<UserRow>(
            `SELECT id, email, password_hash, name, github_id, avatar_url, created_at
             FROM users
             WHERE github_id = $1
             LIMIT 1`,
            [profile.githubId],
          );

          if (byGithub.rows.length > 0) {
            const existing = byGithub.rows[0];
            if (!existing.avatar_url && profile.avatarUrl) {
              const updated = await dbClient.query<UserRow>(
                `UPDATE users
                 SET avatar_url = $1
                 WHERE id = $2
                 RETURNING id, email, password_hash, name, github_id, avatar_url, created_at`,
                [profile.avatarUrl, existing.id],
              );
              userRow = updated.rows[0];
            } else {
              userRow = existing;
            }
          } else {
            const byEmail = profile.emailVerified
              ? await dbClient.query<UserRow>(
                  `SELECT id, email, password_hash, name, github_id, avatar_url, created_at
                   FROM users
                   WHERE LOWER(email) = LOWER($1)
                   LIMIT 1`,
                  [profile.email],
                )
              : { rows: [] as UserRow[] };

            if (byEmail.rows.length > 0) {
              const existingByEmail = byEmail.rows[0];
              if (existingByEmail.github_id && existingByEmail.github_id !== profile.githubId) {
                throw new ConflictException(
                  'An account with this email is already linked to a different GitHub account',
                );
              }
              const updated = await dbClient.query<UserRow>(
                `UPDATE users
                 SET github_id = $1,
                     avatar_url = COALESCE(avatar_url, $2)
                 WHERE id = $3
                 RETURNING id, email, password_hash, name, github_id, avatar_url, created_at`,
                [profile.githubId, profile.avatarUrl, existingByEmail.id],
              );
              userRow = updated.rows[0];
              linkedExistingAccount = true;
            } else {
              const inserted = await dbClient.query<UserRow>(
                `INSERT INTO users (email, password_hash, name, github_id, avatar_url)
                 VALUES ($1, NULL, $2, $3, $4)
                 RETURNING id, email, password_hash, name, github_id, avatar_url, created_at`,
                [profile.email.toLowerCase(), profile.name, profile.githubId, profile.avatarUrl],
              );
              userRow = inserted.rows[0];
            }
          }
        }

        await dbClient.query(
          `INSERT INTO sessions (user_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [userRow.id, tokenHash, expiresAt.toISOString()],
        );

        return { userRow, linkedExistingAccount };
      });

      return {
        sessionToken,
        expiresAt: expiresAt.toISOString(),
        user: toPublicUser(outcome.userRow),
        mode: statePayload.mode,
        linkedExistingAccount: outcome.linkedExistingAccount,
        redirectTo: sanitizeRedirectPath(
          statePayload.redirectTo,
          statePayload.mode === 'link' ? '/organizations' : '/',
        ),
      };
    } catch (err) {
      if (err instanceof ConflictException || err instanceof BadRequestException) {
        throw err;
      }
      if (isUniqueViolation(err)) {
        throw new ConflictException('This GitHub account is already connected to another user');
      }
      throw err;
    }
  }

  async disconnect(userId: string): Promise<GithubDisconnectResponse> {
    const res = await this.database.query<UserRow>(
      `SELECT id, email, password_hash, name, github_id, avatar_url, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [userId],
    );
    const user = res.rows[0];
    if (!user) {
      throw new BadRequestException('User not found');
    }
    if (!user.password_hash) {
      throw new ConflictException(
        'Cannot disconnect GitHub from an OAuth-only account without a password set',
      );
    }

    const updated = await this.database.query<UserRow>(
      `UPDATE users
       SET github_id = NULL
       WHERE id = $1
       RETURNING id, email, password_hash, name, github_id, avatar_url, created_at`,
      [userId],
    );

    return {
      disconnected: true,
      user: toPublicUser(updated.rows[0]),
    };
  }
}
