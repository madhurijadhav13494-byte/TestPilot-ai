import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import { EnvConfig } from '../common/config';
import { DatabaseService, ReleasableClient } from '../common/database';
import { SESSION_COOKIE_NAME } from './auth.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from './password.util';
import { extractSessionToken, parseCookies, SessionAuthGuard } from './session-auth.guard';

const TEST_SECRET = 'test-session-secret-that-is-at-least-32-chars-long';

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
  created_at: Date;
  revoked_at: Date | null;
}

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return {
    rows,
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    fields: [],
  };
}

function createInMemoryDatabase(seedUsers: StoredUser[] = [], seedSessions: StoredSession[] = []) {
  const users = [...seedUsers];
  const sessions = [...seedSessions];
  let userSeq = users.length + 1;
  let sessionSeq = sessions.length + 1;

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const normalized = text.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('SELECT id FROM users WHERE LOWER(email) = LOWER($1)')) {
      const email = String(values[0]).toLowerCase();
      const match = users.find((u) => u.email.toLowerCase() === email);
      return makeResult((match ? [{ id: match.id }] : []) as unknown as T[]);
    }

    if (normalized.startsWith('SELECT id, email, password_hash, name, github_id, avatar_url, created_at FROM users WHERE LOWER(email) = LOWER($1)')) {
      const email = String(values[0]).toLowerCase();
      const match = users.find((u) => u.email.toLowerCase() === email);
      return makeResult((match ? [match] : []) as unknown as T[]);
    }

    if (normalized.startsWith('INSERT INTO users (email, password_hash, name)')) {
      const email = String(values[0]);
      if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
        const err = new Error('duplicate key value violates unique constraint') as Error & {
          code: string;
        };
        err.code = '23505';
        throw err;
      }
      const user: StoredUser = {
        id: `user-${userSeq++}`,
        email,
        password_hash: values[1] === null ? null : String(values[1]),
        name: String(values[2]),
        github_id: null,
        avatar_url: null,
        created_at: new Date('2026-12-31T10:00:00.000Z'),
      };
      users.push(user);
      return makeResult([user] as unknown as T[]);
    }

    if (normalized.startsWith('INSERT INTO sessions (user_id, token_hash, expires_at)')) {
      const session: StoredSession = {
        id: `session-${sessionSeq++}`,
        user_id: String(values[0]),
        token_hash: String(values[1]),
        expires_at: new Date(String(values[2])),
        created_at: new Date('2026-12-31T10:00:00.000Z'),
        revoked_at: null,
      };
      sessions.push(session);
      return makeResult([session] as unknown as T[]);
    }

    if (normalized.includes('FROM sessions s INNER JOIN users u ON u.id = s.user_id')) {
      const tokenHash = String(values[0]);
      const now = Date.now();
      const session = sessions.find(
        (s) => s.token_hash === tokenHash && s.revoked_at === null && s.expires_at.getTime() > now,
      );
      if (!session) {
        return makeResult([]);
      }
      const user = users.find((u) => u.id === session.user_id);
      if (!user) {
        return makeResult([]);
      }
      return makeResult([
        {
          session_id: session.id,
          session_expires_at: session.expires_at,
          session_created_at: session.created_at,
          session_revoked_at: session.revoked_at,
          ...user,
        },
      ] as unknown as T[]);
    }

    if (normalized.startsWith('UPDATE sessions SET revoked_at = NOW()')) {
      const tokenHash = String(values[0]);
      const now = Date.now();
      const session = sessions.find(
        (s) => s.token_hash === tokenHash && s.revoked_at === null && s.expires_at.getTime() > now,
      );
      if (!session) {
        return makeResult([]);
      }
      session.revoked_at = new Date();
      return makeResult([{ id: session.id }] as unknown as T[]);
    }

    throw new Error(`Unhandled SQL in fake database: ${normalized}`);
  };

  const client: ReleasableClient = {
    query,
    release: () => undefined,
  };

  const service = {
    query,
    withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>): Promise<T> => fn(client),
    withClient: async <T>(fn: (c: ReleasableClient) => Promise<T>): Promise<T> => fn(client),
  } as unknown as DatabaseService;

  return { service, users, sessions };
}

function createMockReqRes(options: { cookie?: string; authorization?: string; secure?: boolean; forwardedProto?: string } = {}) {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.authorization) headers.authorization = options.authorization;
  if (options.forwardedProto) headers['x-forwarded-proto'] = options.forwardedProto;

  const req = {
    headers,
    secure: options.secure ?? false,
  } as unknown as Request;

  const cookieCalls: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
  const clearCookieCalls: Array<{ name: string; options: Record<string, unknown> }> = [];

  const res = {
    cookie: vi.fn((name: string, value: string, opts: Record<string, unknown>) => {
      cookieCalls.push({ name, value, options: opts });
      return res;
    }),
    clearCookie: vi.fn((name: string, opts: Record<string, unknown>) => {
      clearCookieCalls.push({ name, options: opts });
      return res;
    }),
  } as unknown as Response;

  return { req, res, cookieCalls, clearCookieCalls };
}

describe('auth module', () => {
  const config = new ConfigService<EnvConfig, true>({
    SESSION_SECRET: TEST_SECRET,
  } as EnvConfig);

  let aliceHash: string;
  let existingActiveToken: string;
  let expiredToken: string;
  let revokedToken: string;

  beforeAll(async () => {
    aliceHash = await hashPassword('ExistingPass123');
    existingActiveToken = generateSessionToken();
    expiredToken = generateSessionToken();
    revokedToken = generateSessionToken();
  });

  function createSeededFixture() {
    const seedUsers: StoredUser[] = [
      {
        id: 'user-alice',
        email: 'alice@example.com',
        password_hash: aliceHash,
        name: 'Alice Tester',
        github_id: 'gh-alice-1',
        avatar_url: 'https://avatars.example.com/alice.png',
        created_at: new Date('2026-12-01T08:00:00.000Z'),
      },
      {
        id: 'user-oauth',
        email: 'oauth@example.com',
        password_hash: null,
        name: 'OAuth Only User',
        github_id: 'gh-oauth-2',
        avatar_url: null,
        created_at: new Date('2026-12-02T08:00:00.000Z'),
      },
    ];

    const seedSessions: StoredSession[] = [
      {
        id: 'session-active',
        user_id: 'user-alice',
        token_hash: hashSessionToken(existingActiveToken, TEST_SECRET),
        expires_at: new Date(Date.now() + 60 * 60 * 1000),
        created_at: new Date('2026-12-30T08:00:00.000Z'),
        revoked_at: null,
      },
      {
        id: 'session-expired',
        user_id: 'user-alice',
        token_hash: hashSessionToken(expiredToken, TEST_SECRET),
        expires_at: new Date(Date.now() - 60 * 1000),
        created_at: new Date('2026-12-01T08:00:00.000Z'),
        revoked_at: null,
      },
      {
        id: 'session-revoked',
        user_id: 'user-alice',
        token_hash: hashSessionToken(revokedToken, TEST_SECRET),
        expires_at: new Date(Date.now() + 60 * 60 * 1000),
        created_at: new Date('2026-12-20T08:00:00.000Z'),
        revoked_at: new Date('2026-12-21T08:00:00.000Z'),
      },
    ];

    const db = createInMemoryDatabase(seedUsers, seedSessions);
    const service = new AuthService(db.service, config);
    const controller = new AuthController(service);
    const guard = new SessionAuthGuard(service);
    return { db, service, controller, guard };
  }

  describe('initial migration SQL (T009)', () => {
    it('defines users, organizations, organization_members, sessions, and invitations tables', () => {
      const migrationPath = resolve(
        __dirname,
        '../../../../db/migrations/0001_initial_auth_and_orgs.sql',
      );
      const sql = readFileSync(migrationPath, 'utf8');

      expect(sql).toContain('CREATE TABLE IF NOT EXISTS users');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS organizations');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS organization_members');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS sessions');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS invitations');
      expect(sql).toContain('REFERENCES organizations(id) ON DELETE CASCADE');
      expect(sql).toContain('REFERENCES users(id) ON DELETE CASCADE');
      expect(sql).toContain("CHECK (role IN ('admin', 'developer', 'qa_engineer', 'viewer'))");
      expect(sql).toContain("CHECK (status IN ('pending', 'accepted', 'expired', 'revoked'))");
      expect(sql).toContain('users_email_lower_uidx');
      expect(sql).toContain('invitations_pending_org_email_uidx');
    });
  });

  describe('password utility and token parsing', () => {
    it('hashes and verifies passwords using salted scrypt', async () => {
      const hash = await hashPassword('StrongPass99');
      expect(hash.startsWith('scrypt$')).toBe(true);
      expect(hash).not.toContain('StrongPass99');
      expect(await verifyPassword('StrongPass99', hash)).toBe(true);
      expect(await verifyPassword('WrongPass99', hash)).toBe(false);
      expect(await verifyPassword('StrongPass99', null)).toBe(false);
      expect(await verifyPassword('StrongPass99', 'invalid-format')).toBe(false);
    });

    it('parses cookies and extracts bearer or cookie session tokens', () => {
      expect(parseCookies('foo=bar; tp_session=abc%2B123; other=1')).toEqual({
        foo: 'bar',
        tp_session: 'abc+123',
        other: '1',
      });

      const bearerReq = {
        headers: { authorization: 'Bearer header-token', cookie: 'tp_session=cookie-token' },
      } as unknown as Request;
      expect(extractSessionToken(bearerReq)).toBe('header-token');

      const cookieReq = {
        headers: { cookie: 'tp_session=cookie-token' },
      } as unknown as Request;
      expect(extractSessionToken(cookieReq)).toBe('cookie-token');
    });
  });

  describe('register endpoint', () => {
    it('registers a new user alongside existing users, hashes password and token, and sets HttpOnly cookie', async () => {
      const { db, controller } = createSeededFixture();
      const { req, res, cookieCalls } = createMockReqRes({ forwardedProto: 'https' });

      const result = await controller.register(
        { email: '  Bob@Example.com ', password: 'Password123', name: 'Bob Builder' },
        req,
        res,
      );

      expect(result.email).toBe('bob@example.com');
      expect(result.name).toBe('Bob Builder');
      expect(result.userId).toBe(result.user.id);
      expect(result.sessionToken.length).toBeGreaterThan(20);
      expect(result.user.githubConnected).toBe(false);

      const storedUser = db.users.find((u) => u.email === 'bob@example.com');
      expect(storedUser).toBeDefined();
      expect(storedUser?.password_hash?.startsWith('scrypt$')).toBe(true);
      expect(storedUser?.password_hash).not.toBe('Password123');

      const storedSession = db.sessions.find((s) => s.user_id === storedUser?.id);
      expect(storedSession).toBeDefined();
      expect(storedSession?.token_hash).not.toBe(result.sessionToken);
      expect(storedSession?.token_hash).toBe(hashSessionToken(result.sessionToken, TEST_SECRET));

      expect(cookieCalls).toHaveLength(1);
      expect(cookieCalls[0].name).toBe(SESSION_COOKIE_NAME);
      expect(cookieCalls[0].value).toBe(result.sessionToken);
      expect(cookieCalls[0].options).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        path: '/',
      });
    });

    it('rejects duplicate email registration (case-insensitive) with 409', async () => {
      const { controller } = createSeededFixture();
      const { req, res } = createMockReqRes();

      await expect(
        controller.register(
          { email: 'ALICE@example.com', password: 'AnotherPassword1', name: 'Duplicate Alice' },
          req,
          res,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects weak password with 422', async () => {
      const { controller } = createSeededFixture();
      const { req, res } = createMockReqRes();

      await expect(
        controller.register(
          { email: 'weak@example.com', password: 'short', name: 'Weak Pass' },
          req,
          res,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('rejects invalid payload with 400', async () => {
      const { controller } = createSeededFixture();
      const { req, res } = createMockReqRes();

      await expect(
        controller.register({ email: 'not-an-email', password: 'Password1', name: '' }, req, res),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('login endpoint', () => {
    it('logs in an existing pre-seeded user with correct credentials and creates a new session', async () => {
      const { db, controller } = createSeededFixture();
      const initialSessions = db.sessions.length;
      const { req, res, cookieCalls } = createMockReqRes();

      const result = await controller.login(
        { email: 'Alice@Example.com', password: 'ExistingPass123' },
        req,
        res,
      );

      expect(result.user.id).toBe('user-alice');
      expect(result.user.githubConnected).toBe(true);
      expect(result.sessionToken.length).toBeGreaterThan(20);
      expect(db.sessions.length).toBe(initialSessions + 1);
      expect(cookieCalls[0].options).toMatchObject({ httpOnly: true, secure: false });
    });

    it('rejects wrong password, unknown user, and OAuth-only accounts with 401', async () => {
      const { controller } = createSeededFixture();
      const { req, res } = createMockReqRes();

      await expect(
        controller.login({ email: 'alice@example.com', password: 'WrongPassword1' }, req, res),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      await expect(
        controller.login({ email: 'nobody@example.com', password: 'ExistingPass123' }, req, res),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      await expect(
        controller.login({ email: 'oauth@example.com', password: 'ExistingPass123' }, req, res),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('session and logout endpoints + guard', () => {
    it('returns the current session for a valid pre-seeded cookie or bearer token', async () => {
      const { controller } = createSeededFixture();

      const cookieCtx = createMockReqRes({ cookie: `${SESSION_COOKIE_NAME}=${existingActiveToken}` });
      const fromCookie = await controller.getSession(cookieCtx.req);
      expect(fromCookie.user.email).toBe('alice@example.com');
      expect(fromCookie.session.id).toBe('session-active');

      const bearerCtx = createMockReqRes({ authorization: `Bearer ${existingActiveToken}` });
      const fromBearer = await controller.getMe(bearerCtx.req);
      expect(fromBearer.user.id).toBe('user-alice');
    });

    it('rejects missing, expired, and revoked sessions with 401', async () => {
      const { controller } = createSeededFixture();

      await expect(controller.getSession(createMockReqRes().req)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(
        controller.getSession(createMockReqRes({ cookie: `${SESSION_COOKIE_NAME}=${expiredToken}` }).req),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      await expect(
        controller.getSession(createMockReqRes({ cookie: `${SESSION_COOKIE_NAME}=${revokedToken}` }).req),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('revokes an active session on logout, clears cookie, and blocks reuse', async () => {
      const { controller } = createSeededFixture();
      const { req, res, clearCookieCalls } = createMockReqRes({
        cookie: `${SESSION_COOKIE_NAME}=${existingActiveToken}`,
      });

      await controller.logout(req, res);
      expect(clearCookieCalls).toHaveLength(1);
      expect(clearCookieCalls[0].name).toBe(SESSION_COOKIE_NAME);

      await expect(controller.getSession(req)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('clears cookie and returns 401 when logging out with an invalid token', async () => {
      const { controller } = createSeededFixture();
      const { req, res, clearCookieCalls } = createMockReqRes({
        cookie: `${SESSION_COOKIE_NAME}=${revokedToken}`,
      });

      await expect(controller.logout(req, res)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(clearCookieCalls).toHaveLength(1);
    });

    it('authorizes valid requests and rejects unauthenticated requests via SessionAuthGuard', async () => {
      const { guard } = createSeededFixture();

      const reqObj: Record<string, unknown> = {
        headers: { authorization: `Bearer ${existingActiveToken}` },
      };
      const validContext = {
        switchToHttp: () => ({ getRequest: () => reqObj }),
      } as unknown as ExecutionContext;
      expect(await guard.canActivate(validContext)).toBe(true);
      expect((reqObj.authSession as { user: { id: string } }).user.id).toBe('user-alice');

      const missingContext = {
        switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
      } as unknown as ExecutionContext;
      await expect(guard.canActivate(missingContext)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
