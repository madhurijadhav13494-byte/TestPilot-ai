import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../common/config';
import { DatabaseService } from '../common/database';
import { PG_UNIQUE_VIOLATION, SESSION_TTL_MS } from './auth.constants';
import { checkPasswordStrength, loginSchema, registerSchema } from './auth.schemas';
import type {
  AuthenticatedSession,
  LoginResponse,
  PublicUser,
  RegisterResponse,
  SessionUserRow,
  UserRow,
} from './auth.types';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from './password.util';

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

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === PG_UNIQUE_VIOLATION
  );
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  private getSessionSecret(): string {
    return this.config.get('SESSION_SECRET', { infer: true });
  }

  async register(rawInput: unknown): Promise<RegisterResponse> {
    const parsed = registerSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid registration details',
        errors: details,
      });
    }

    const { email, password, name } = parsed.data;
    const passwordIssues = checkPasswordStrength(password);
    if (passwordIssues.length > 0) {
      throw new UnprocessableEntityException({
        message: passwordIssues[0],
        errors: passwordIssues,
      });
    }

    const passwordHash = await hashPassword(password);
    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken, this.getSessionSecret());
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    try {
      const userRow = await this.database.withTransaction(async (client) => {
        const existing = await client.query<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
          [email],
        );
        if (existing.rows.length > 0) {
          throw new ConflictException('An account with this email already exists');
        }

        const insertedUser = await client.query<UserRow>(
          `INSERT INTO users (email, password_hash, name)
           VALUES ($1, $2, $3)
           RETURNING id, email, password_hash, name, github_id, avatar_url, created_at`,
          [email, passwordHash, name],
        );
        const user = insertedUser.rows[0];

        await client.query(
          `INSERT INTO sessions (user_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [user.id, tokenHash, expiresAt.toISOString()],
        );

        return user;
      });

      const publicUser = toPublicUser(userRow);
      return {
        userId: publicUser.id,
        email: publicUser.email,
        name: publicUser.name,
        sessionToken,
        expiresAt: expiresAt.toISOString(),
        user: publicUser,
      };
    } catch (err) {
      if (err instanceof ConflictException) {
        throw err;
      }
      if (isUniqueViolation(err)) {
        throw new ConflictException('An account with this email already exists');
      }
      throw err;
    }
  }

  async login(rawInput: unknown): Promise<LoginResponse> {
    const parsed = loginSchema.safeParse(rawInput);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message);
      throw new BadRequestException({
        message: details[0] ?? 'Invalid login details',
        errors: details,
      });
    }

    const { email, password } = parsed.data;
    const result = await this.database.query<UserRow>(
      `SELECT id, email, password_hash, name, github_id, avatar_url, created_at
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [email],
    );
    const userRow = result.rows[0];

    const validPassword = userRow ? await verifyPassword(password, userRow.password_hash) : false;
    if (!userRow || !validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken, this.getSessionSecret());
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.database.query(
      `INSERT INTO sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [userRow.id, tokenHash, expiresAt.toISOString()],
    );

    return {
      sessionToken,
      expiresAt: expiresAt.toISOString(),
      user: toPublicUser(userRow),
    };
  }

  async getSessionByToken(rawToken: string): Promise<AuthenticatedSession | null> {
    const tokenHash = hashSessionToken(rawToken, this.getSessionSecret());
    const result = await this.database.query<SessionUserRow>(
      `SELECT
         s.id AS session_id,
         s.expires_at AS session_expires_at,
         s.created_at AS session_created_at,
         s.revoked_at AS session_revoked_at,
         u.id,
         u.email,
         u.password_hash,
         u.name,
         u.github_id,
         u.avatar_url,
         u.created_at
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > NOW()
       LIMIT 1`,
      [tokenHash],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      user: toPublicUser(row),
      session: {
        id: row.session_id,
        expiresAt: toIsoString(row.session_expires_at),
        createdAt: toIsoString(row.session_created_at),
      },
    };
  }

  async logout(rawToken: string | null): Promise<void> {
    if (!rawToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const tokenHash = hashSessionToken(rawToken, this.getSessionSecret());
    const result = await this.database.query<{ id: string }>(
      `UPDATE sessions
       SET revoked_at = NOW()
       WHERE token_hash = $1
         AND revoked_at IS NULL
         AND expires_at > NOW()
       RETURNING id`,
      [tokenHash],
    );

    if (result.rows.length === 0) {
      throw new UnauthorizedException('Invalid or expired session');
    }
  }
}
