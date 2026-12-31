import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../../common/config';
import type { DatabaseService, ReleasableClient } from '../../common/database';
import { SESSION_COOKIE_NAME } from '../auth.constants';
import type { AuthService } from '../auth.service';
import { GithubAuthController } from './github.controller';
import { GithubAuthService } from './github.service';
import {
  OAUTH_STATE_COOKIE_NAME,
  type GithubOAuthClient,
  type GithubProfile,
} from './github.types';

const TEST_SECRET = 'github-oauth-test-secret-that-is-at-least-32-chars';

interface StoredUser {
  id: string;
  email: string;
  password_hash: string | null;
  name: string;
  github_id: string | null;
  avatar_url: string | null;
  created_at: Date;
}

interface StoredSession {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
}

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createFakeDb(seedUsers: StoredUser[]) {
  const users = seedUsers.map((u) => ({ ...u }));
  const sessions: StoredSession[] = [];
  let userSeq = users.length + 1;
  let sessionSeq = 1;

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT github_id, avatar_url FROM users WHERE id = $1')) {
      const user = users.find((u) => u.id === values[0]);
      return makeResult(
        (user ? [{ github_id: user.github_id, avatar_url: user.avatar_url }] : []) as unknown as T[],
      );
    }

    if (sql.startsWith('SELECT id FROM users WHERE github_id = $1 AND id <> $2')) {
      const conflict = users.find((u) => u.github_id === values[0] && u.id !== values[1]);
      return makeResult((conflict ? [{ id: conflict.id }] : []) as unknown as T[]);
    }

    if (
      sql.startsWith(
        'SELECT id, email, password_hash, name, github_id, avatar_url, created_at FROM users WHERE github_id = $1',
      )
    ) {
      const user = users.find((u) => u.github_id === values[0]);
      return makeResult((user ? [user] : []) as unknown as T[]);
    }

    if (
      sql.startsWith(
        'SELECT id, email, password_hash, name, github_id, avatar_url, created_at FROM users WHERE LOWER(email) = LOWER($1)',
      )
    ) {
      const email = String(values[0]).toLowerCase();
      const user = users.find((u) => u.email.toLowerCase() === email);
      return makeResult((user ? [user] : []) as unknown as T[]);
    }

    if (
      sql.startsWith(
        'SELECT id, email, password_hash, name, github_id, avatar_url, created_at FROM users WHERE id = $1',
      )
    ) {
      const user = users.find((u) => u.id === values[0]);
      return makeResult((user ? [user] : []) as unknown as T[]);
    }

    if (sql.startsWith('UPDATE users SET github_id = $1, avatar_url = COALESCE(avatar_url, $2)')) {
      const user = users.find((u) => u.id === values[2]);
      if (!user) return makeResult([]);
      user.github_id = String(values[0]);
      if (!user.avatar_url && values[1]) {
        user.avatar_url = String(values[1]);
      }
      return makeResult([user] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE users SET avatar_url = $1 WHERE id = $2')) {
      const user = users.find((u) => u.id === values[1]);
      if (!user) return makeResult([]);
      user.avatar_url = String(values[0]);
      return makeResult([user] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE users SET github_id = NULL WHERE id = $1')) {
      const user = users.find((u) => u.id === values[0]);
      if (!user) return makeResult([]);
      user.github_id = null;
      return makeResult([user] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO users (email, password_hash, name, github_id, avatar_url)')) {
      const user: StoredUser = {
        id: `user-gh-${userSeq++}`,
        email: String(values[0]),
        password_hash: null,
        name: String(values[1]),
        github_id: String(values[2]),
        avatar_url: values[3] ? String(values[3]) : null,
        created_at: new Date('2026-12-31T10:00:00.000Z'),
      };
      users.push(user);
      return makeResult([user] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO sessions (user_id, token_hash, expires_at)')) {
      const session: StoredSession = {
        id: `session-${sessionSeq++}`,
        user_id: String(values[0]),
        token_hash: String(values[1]),
        expires_at: new Date(String(values[2])),
      };
      sessions.push(session);
      return makeResult([session] as unknown as T[]);
    }

    throw new Error(`Unhandled SQL in github fake DB: ${sql}`);
  };

  const client: ReleasableClient = { query, release: () => undefined };
  const service = {
    query,
    withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
  } as unknown as DatabaseService;

  return { service, users, sessions };
}

function createSeedUsers(): StoredUser[] {
  return [
    {
      id: 'user-alice',
      email: 'alice@example.com',
      password_hash: 'scrypt$salt$hash',
      name: 'Alice Existing',
      github_id: null,
      avatar_url: null,
      created_at: new Date('2026-12-01T00:00:00.000Z'),
    },
    {
      id: 'user-bob',
      email: 'bob@example.com',
      password_hash: 'scrypt$salt$hash',
      name: 'Bob Linked',
      github_id: 'gh-2002',
      avatar_url: 'https://avatars.example.com/bob.png',
      created_at: new Date('2026-12-02T00:00:00.000Z'),
    },
    {
      id: 'user-oauth',
      email: 'oauth-only@example.com',
      password_hash: null,
      name: 'OAuth Only',
      github_id: 'gh-3003',
      avatar_url: null,
      created_at: new Date('2026-12-03T00:00:00.000Z'),
    },
  ];
}

function createMockGithubClient(profile: GithubProfile): GithubOAuthClient {
  return {
    exchangeCodeForToken: vi.fn(async () => 'gho_mock_token_value'),
    fetchUserProfile: vi.fn(async () => profile),
  };
}

describe('GithubAuthService & GithubAuthController (T027)', () => {
  const configuredEnv = new ConfigService<EnvConfig, true>({
    SESSION_SECRET: TEST_SECRET,
    GITHUB_CLIENT_ID: 'gh-client-id',
    GITHUB_CLIENT_SECRET: 'gh-client-secret',
  } as EnvConfig);

  const unconfiguredEnv = new ConfigService<EnvConfig, true>({
    SESSION_SECRET: TEST_SECRET,
  } as EnvConfig);

  it('reports unconfigured status and throws 503 when OAuth credentials are missing', async () => {
    const db = createFakeDb(createSeedUsers());
    const service = new GithubAuthService(db.service, unconfiguredEnv);

    expect(await service.getStatus('user-alice')).toEqual({
      configured: false,
      connected: false,
      githubId: null,
      avatarUrl: null,
      authorizePath: '/api/v1/auth/github',
    });

    expect(() =>
      service.buildAuthorizationRedirect({
        callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
      }),
    ).toThrow(ServiceUnavailableException);
  });

  it('links GitHub to an existing logged-in user without duplicating the account', async () => {
    const db = createFakeDb(createSeedUsers());
    const mockClient = createMockGithubClient({
      githubId: 'gh-1001',
      login: 'alice-gh',
      name: 'Alice GH',
      email: 'alice-different@github.com',
      emailVerified: true,
      avatarUrl: 'https://avatars.example.com/alice.png',
    });
    const service = new GithubAuthService(db.service, configuredEnv, mockClient);

    const { state } = service.buildAuthorizationRedirect({
      userId: 'user-alice',
      redirectTo: '/organizations',
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    const result = await service.handleCallback({
      code: 'valid-code',
      state,
      cookieState: state,
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    expect(db.users).toHaveLength(3);
    expect(result.user.id).toBe('user-alice');
    expect(result.user.githubConnected).toBe(true);
    expect(result.linkedExistingAccount).toBe(true);
    expect(result.mode).toBe('link');
    expect(db.users.find((u) => u.id === 'user-alice')?.github_id).toBe('gh-1001');
    expect(db.sessions).toHaveLength(1);
  });

  it('logs in an existing user matching github_id on OAuth login flow', async () => {
    const db = createFakeDb(createSeedUsers());
    const mockClient = createMockGithubClient({
      githubId: 'gh-2002',
      login: 'bob-gh',
      name: 'Bob Linked',
      email: 'bob@example.com',
      emailVerified: true,
      avatarUrl: 'https://avatars.example.com/bob.png',
    });
    const service = new GithubAuthService(db.service, configuredEnv, mockClient);

    const { state } = service.buildAuthorizationRedirect({
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    const result = await service.handleCallback({
      code: 'valid-code',
      state,
      cookieState: state,
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    expect(db.users).toHaveLength(3);
    expect(result.user.id).toBe('user-bob');
    expect(result.linkedExistingAccount).toBe(false);
  });

  it('links existing user by verified email instead of duplicating during OAuth login', async () => {
    const db = createFakeDb(createSeedUsers());
    const mockClient = createMockGithubClient({
      githubId: 'gh-9999',
      login: 'alice-gh',
      name: 'Alice',
      email: 'ALICE@example.com',
      emailVerified: true,
      avatarUrl: 'https://avatars.example.com/alice2.png',
    });
    const service = new GithubAuthService(db.service, configuredEnv, mockClient);

    const { state } = service.buildAuthorizationRedirect({
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    const result = await service.handleCallback({
      code: 'valid-code',
      state,
      cookieState: state,
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    expect(db.users).toHaveLength(3);
    expect(result.user.id).toBe('user-alice');
    expect(result.linkedExistingAccount).toBe(true);
    expect(db.users.find((u) => u.id === 'user-alice')?.github_id).toBe('gh-9999');
  });

  it('creates a new OAuth-only user when neither github_id nor email matches', async () => {
    const db = createFakeDb(createSeedUsers());
    const mockClient = createMockGithubClient({
      githubId: 'gh-7777',
      login: 'new-dev',
      name: 'New Developer',
      email: 'newdev@example.com',
      emailVerified: true,
      avatarUrl: 'https://avatars.example.com/newdev.png',
    });
    const service = new GithubAuthService(db.service, configuredEnv, mockClient);

    const { state } = service.buildAuthorizationRedirect({
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    const result = await service.handleCallback({
      code: 'valid-code',
      state,
      cookieState: state,
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    expect(db.users).toHaveLength(4);
    expect(result.user.email).toBe('newdev@example.com');
    expect(result.user.githubConnected).toBe(true);
    expect(db.users[3].password_hash).toBeNull();
  });

  it('rejects linking a GitHub ID already attached to a different user with 409', async () => {
    const db = createFakeDb(createSeedUsers());
    const mockClient = createMockGithubClient({
      githubId: 'gh-2002', // owned by Bob
      login: 'bob-gh',
      name: 'Bob',
      email: 'bob@example.com',
      emailVerified: true,
      avatarUrl: null,
    });
    const service = new GithubAuthService(db.service, configuredEnv, mockClient);

    const { state } = service.buildAuthorizationRedirect({
      userId: 'user-alice',
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });

    await expect(
      service.handleCallback({
        code: 'code',
        state,
        cookieState: state,
        callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects mismatched or expired OAuth state with 400 and GitHub API failure with 502', async () => {
    const db = createFakeDb(createSeedUsers());
    const failingClient: GithubOAuthClient = {
      exchangeCodeForToken: vi.fn(async () => {
        throw new BadGatewayException('GitHub authorization failed');
      }),
      fetchUserProfile: vi.fn(),
    };
    const service = new GithubAuthService(db.service, configuredEnv, failingClient);

    await expect(
      service.handleCallback({
        code: 'code',
        state: 'state-a',
        cookieState: 'state-b',
        callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const expiredState = service.signState({
      nonce: 'n1',
      mode: 'login',
      redirectTo: '/',
      exp: Date.now() - 1000,
    });
    await expect(
      service.handleCallback({
        code: 'code',
        state: expiredState,
        cookieState: expiredState,
        callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const { state } = service.buildAuthorizationRedirect({
      callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
    });
    await expect(
      service.handleCallback({
        code: 'code',
        state,
        cookieState: state,
        callbackUrl: 'http://127.0.0.1:3000/api/v1/auth/github/callback',
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('disconnects GitHub for password-backed accounts and blocks disconnect for OAuth-only accounts', async () => {
    const db = createFakeDb(createSeedUsers());
    const service = new GithubAuthService(db.service, configuredEnv);

    const disconnected = await service.disconnect('user-bob');
    expect(disconnected.disconnected).toBe(true);
    expect(disconnected.user.githubConnected).toBe(false);

    await expect(service.disconnect('user-oauth')).rejects.toBeInstanceOf(ConflictException);
  });

  it('sets cookies and redirects properly from controller authorize and callback endpoints', async () => {
    const db = createFakeDb(createSeedUsers());
    const mockClient = createMockGithubClient({
      githubId: 'gh-5555',
      login: 'alice-gh',
      name: 'Alice',
      email: 'alice@example.com',
      emailVerified: true,
      avatarUrl: null,
    });
    const service = new GithubAuthService(db.service, configuredEnv, mockClient);
    const mockAuthService = {
      getSessionByToken: vi.fn(async () => ({ user: { id: 'user-alice' } })),
    } as unknown as AuthService;
    const controller = new GithubAuthController(service, mockAuthService);

    const setCookies: Array<{ name: string; value: string }> = [];
    const redirects: string[] = [];
    const req = {
      headers: { host: 'localhost:3000', cookie: `${SESSION_COOKIE_NAME}=tok` },
      protocol: 'http',
      secure: false,
      get: (h: string) => (h.toLowerCase() === 'host' ? 'localhost:3000' : undefined),
    } as unknown as Request;
    const res = {
      cookie: vi.fn((name: string, value: string) => {
        setCookies.push({ name, value });
        return res;
      }),
      clearCookie: vi.fn(() => res),
      redirect: vi.fn((_status: number, url: string) => {
        redirects.push(url);
      }),
    } as unknown as Response;

    await controller.authorize('/organizations', req, res);
    expect(setCookies[0].name).toBe(OAUTH_STATE_COOKIE_NAME);
    expect(redirects[0]).toContain('https://github.com/login/oauth/authorize?');

    const oauthState = setCookies[0].value;
    const callbackReq = {
      headers: {
        host: 'localhost:3000',
        cookie: `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(oauthState)}`,
      },
      protocol: 'http',
      secure: false,
      get: (h: string) => (h.toLowerCase() === 'host' ? 'localhost:3000' : undefined),
    } as unknown as Request;

    await controller.callback('code-123', oauthState, undefined, callbackReq, res);
    expect(setCookies[1].name).toBe(SESSION_COOKIE_NAME);
    expect(redirects[1]).toBe('/organizations?github=connected');
  });
});
