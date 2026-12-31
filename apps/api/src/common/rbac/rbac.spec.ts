import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { QueryResult, QueryResultRow } from 'pg';
import type { AuthenticatedSession } from '../../auth';
import { DatabaseService } from '../database';
import {
  assertSameOrganization,
  assertValidOrganizationId,
  extractOrganizationId,
  requireOrganizationContext,
} from './organization-context';
import {
  hasAnyRole,
  hasMinimumRole,
  isOrganizationRole,
  ORGANIZATION_ID_HEADER,
  ORGANIZATION_ROLES,
  ORG_REQUIRED_METADATA_KEY,
  ROLES_METADATA_KEY,
  ROLE_LABELS,
} from './rbac.constants';
import { RbacController } from './rbac.controller';
import { RequireOrganization, Roles } from './rbac.decorators';
import { RbacGuard } from './rbac.guard';
import { RbacService } from './rbac.service';
import type { OrganizationMembershipRow, OrganizationScopedRequest } from './rbac.types';

const ORG_ACME_ID = '11111111-1111-4111-8111-111111111111';
const ORG_OTHER_ID = '22222222-2222-4222-8222-222222222222';
const ORG_UNKNOWN_ID = '33333333-3333-4333-8333-333333333333';

const USER_ADMIN_ID = 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_DEV_ID = 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_QA_ID = 'aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_VIEWER_ID = 'aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_OUTSIDER_ID = 'aaaaaaa5-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return {
    rows,
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    fields: [],
  };
}

function createSeededMemberships(): OrganizationMembershipRow[] {
  return [
    {
      membership_id: 'mem-1',
      organization_id: ORG_ACME_ID,
      organization_name: 'Acme QA Labs',
      organization_slug: 'acme-qa-labs',
      user_id: USER_ADMIN_ID,
      role: 'admin',
      created_at: new Date('2026-12-30T10:00:00.000Z'),
    },
    {
      membership_id: 'mem-2',
      organization_id: ORG_ACME_ID,
      organization_name: 'Acme QA Labs',
      organization_slug: 'acme-qa-labs',
      user_id: USER_DEV_ID,
      role: 'developer',
      created_at: new Date('2026-12-30T11:00:00.000Z'),
    },
    {
      membership_id: 'mem-3',
      organization_id: ORG_ACME_ID,
      organization_name: 'Acme QA Labs',
      organization_slug: 'acme-qa-labs',
      user_id: USER_QA_ID,
      role: 'qa_engineer',
      created_at: new Date('2026-12-30T12:00:00.000Z'),
    },
    {
      membership_id: 'mem-4',
      organization_id: ORG_ACME_ID,
      organization_name: 'Acme QA Labs',
      organization_slug: 'acme-qa-labs',
      user_id: USER_VIEWER_ID,
      role: 'viewer',
      created_at: new Date('2026-12-30T13:00:00.000Z'),
    },
    {
      membership_id: 'mem-5',
      organization_id: ORG_OTHER_ID,
      organization_name: 'Globex Testing',
      organization_slug: 'globex-testing',
      user_id: USER_OUTSIDER_ID,
      role: 'admin',
      created_at: new Date('2026-12-30T14:00:00.000Z'),
    },
    {
      membership_id: 'mem-6',
      organization_id: ORG_OTHER_ID,
      organization_name: 'Globex Testing',
      organization_slug: 'globex-testing',
      user_id: USER_DEV_ID,
      role: 'viewer',
      created_at: new Date('2026-12-30T15:00:00.000Z'),
    },
  ];
}

function createInMemoryRbacDatabase(seedRows: OrganizationMembershipRow[] = createSeededMemberships()) {
  const rows = [...seedRows];

  const query = vi.fn(async <T extends QueryResultRow = QueryResultRow>(text: string, values: unknown[] = []) => {
    const normalized = text.replace(/\s+/g, ' ').trim();

    if (normalized.includes('WHERE om.user_id = $1 AND om.organization_id = $2')) {
      const userId = String(values[0]);
      const orgId = String(values[1]).toLowerCase();
      const match = rows.find(
        (r) => r.user_id === userId && r.organization_id.toLowerCase() === orgId,
      );
      return makeResult((match ? [match] : []) as unknown as T[]);
    }

    if (normalized.includes('WHERE om.user_id = $1 ORDER BY')) {
      const userId = String(values[0]);
      const matches = rows.filter((r) => r.user_id === userId);
      return makeResult(matches as unknown as T[]);
    }

    throw new Error(`Unexpected SQL query in test stub: ${normalized}`);
  });

  return {
    database: { query } as unknown as DatabaseService,
    query,
  };
}

function makeAuthSession(userId: string, email = 'user@example.com'): AuthenticatedSession {
  return {
    user: {
      id: userId,
      email,
      name: 'Seeded User',
      avatarUrl: null,
      githubConnected: false,
      createdAt: '2026-12-30T09:00:00.000Z',
    },
    session: {
      id: 'session-1',
      expiresAt: '2027-01-07T09:00:00.000Z',
      createdAt: '2026-12-31T09:00:00.000Z',
    },
  };
}

function createMockExecutionContext(
  req: Partial<OrganizationScopedRequest>,
  handler: (...args: unknown[]) => unknown,
  targetClass: new (...args: never[]) => unknown,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
    getHandler: () => handler,
    getClass: () => targetClass,
  } as unknown as ExecutionContext;
}

class SampleProtectedController {
  @Roles('admin')
  adminOnly() {
    return true;
  }

  @Roles('admin', 'developer')
  devAndAdmin() {
    return true;
  }

  @Roles('admin', 'developer', 'qa_engineer')
  contributors() {
    return true;
  }

  @Roles('admin', 'developer', 'qa_engineer', 'viewer')
  allMembers() {
    return true;
  }

  @RequireOrganization(true)
  orgOnly() {
    return true;
  }

  @RequireOrganization(false)
  optionalOrg() {
    return true;
  }
}

describe('RBAC constants and helpers', () => {
  it('validates the four supported organization roles', () => {
    expect(ORGANIZATION_ROLES).toEqual(['admin', 'developer', 'qa_engineer', 'viewer']);
    expect(isOrganizationRole('admin')).toBe(true);
    expect(isOrganizationRole('developer')).toBe(true);
    expect(isOrganizationRole('qa_engineer')).toBe(true);
    expect(isOrganizationRole('viewer')).toBe(true);
    expect(isOrganizationRole('owner')).toBe(false);
    expect(isOrganizationRole('superadmin')).toBe(false);
    expect(ROLE_LABELS.qa_engineer).toBe('QA Engineer');
  });

  it('evaluates explicit role membership and hierarchy accurately', () => {
    expect(hasAnyRole('qa_engineer', ['admin', 'qa_engineer'])).toBe(true);
    expect(hasAnyRole('viewer', ['admin', 'developer'])).toBe(false);
    expect(hasMinimumRole('admin', 'developer')).toBe(true);
    expect(hasMinimumRole('developer', 'qa_engineer')).toBe(true);
    expect(hasMinimumRole('qa_engineer', 'viewer')).toBe(true);
    expect(hasMinimumRole('viewer', 'qa_engineer')).toBe(false);
  });

  it('extracts organization ID from header, param, query, and body with header precedence', () => {
    expect(
      extractOrganizationId({
        headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID },
        params: { organizationId: ORG_OTHER_ID },
        query: { organizationId: ORG_UNKNOWN_ID },
        body: { organizationId: ORG_UNKNOWN_ID },
      } as unknown as OrganizationScopedRequest),
    ).toEqual({ organizationId: ORG_ACME_ID, source: 'header' });

    expect(
      extractOrganizationId({
        headers: {},
        params: { organizationId: ORG_ACME_ID },
        query: {},
        body: {},
      } as unknown as OrganizationScopedRequest),
    ).toEqual({ organizationId: ORG_ACME_ID, source: 'param' });

    expect(
      extractOrganizationId({
        headers: {},
        params: {},
        query: { orgId: ORG_OTHER_ID },
        body: {},
      } as unknown as OrganizationScopedRequest),
    ).toEqual({ organizationId: ORG_OTHER_ID, source: 'query' });

    expect(
      extractOrganizationId({
        headers: {},
        params: {},
        query: {},
        body: { organizationId: ORG_ACME_ID },
      } as unknown as OrganizationScopedRequest),
    ).toEqual({ organizationId: ORG_ACME_ID, source: 'body' });
  });

  it('rejects multiple organization ID headers and invalid UUIDs', () => {
    expect(() =>
      extractOrganizationId({
        headers: { [ORGANIZATION_ID_HEADER]: [ORG_ACME_ID, ORG_OTHER_ID] },
        params: {},
        query: {},
        body: {},
      } as unknown as OrganizationScopedRequest),
    ).toThrow(BadRequestException);

    expect(() => assertValidOrganizationId('not-a-uuid')).toThrow(BadRequestException);
    expect(assertValidOrganizationId(` ${ORG_ACME_ID} `)).toBe(ORG_ACME_ID);
  });

  it('enforces cross-tenant guard helper assertSameOrganization and requireOrganizationContext', () => {
    const context = {
      membershipId: 'mem-1',
      organizationId: ORG_ACME_ID,
      organizationName: 'Acme QA Labs',
      organizationSlug: 'acme-qa-labs',
      userId: USER_ADMIN_ID,
      role: 'admin' as const,
      source: 'header' as const,
    };

    expect(() => assertSameOrganization(context, ORG_ACME_ID)).not.toThrow();
    expect(() => assertSameOrganization(context, ORG_OTHER_ID)).toThrow(ForbiddenException);
    expect(requireOrganizationContext({ organizationContext: context } as OrganizationScopedRequest)).toEqual(
      context,
    );
    expect(() => requireOrganizationContext({} as OrganizationScopedRequest)).toThrow(
      ForbiddenException,
    );
  });
});

describe('RbacGuard and RbacService', () => {
  it('stores role and org metadata through decorators', () => {
    const reflector = new Reflector();
    expect(reflector.get(ROLES_METADATA_KEY, SampleProtectedController.prototype.adminOnly)).toEqual([
      'admin',
    ]);
    expect(
      reflector.get(ORG_REQUIRED_METADATA_KEY, SampleProtectedController.prototype.optionalOrg),
    ).toBe(false);
  });

  it('rejects unauthenticated requests with 401', async () => {
    const { database } = createInMemoryRbacDatabase();
    const service = new RbacService(database);
    const guard = new RbacGuard(new Reflector(), service);

    const ctx = createMockExecutionContext(
      { headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID } },
      SampleProtectedController.prototype.allMembers,
      SampleProtectedController,
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('requires organization ID header or parameter when organization scope is required', async () => {
    const { database } = createInMemoryRbacDatabase();
    const service = new RbacService(database);
    const guard = new RbacGuard(new Reflector(), service);

    const ctx = createMockExecutionContext(
      { authSession: makeAuthSession(USER_ADMIN_ID), headers: {}, params: {}, query: {}, body: {} },
      SampleProtectedController.prototype.orgOnly,
      SampleProtectedController,
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow(BadRequestException);
  });

  it('allows optional-org route when no organization ID is provided', async () => {
    const { database } = createInMemoryRbacDatabase();
    const service = new RbacService(database);
    const guard = new RbacGuard(new Reflector(), service);

    const req: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_VIEWER_ID),
      headers: {},
      params: {},
      query: {},
      body: {},
    };
    const ctx = createMockExecutionContext(
      req,
      SampleProtectedController.prototype.optionalOrg,
      SampleProtectedController,
    );

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.organizationContext).toBeUndefined();
  });

  it('enforces tenant isolation by rejecting non-members with 403', async () => {
    const { database } = createInMemoryRbacDatabase();
    const service = new RbacService(database);
    const guard = new RbacGuard(new Reflector(), service);

    const req: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_OUTSIDER_ID, 'outsider@globex.test'),
      headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID },
      params: {},
      query: {},
      body: {},
    };
    const ctx = createMockExecutionContext(
      req,
      SampleProtectedController.prototype.allMembers,
      SampleProtectedController,
    );

    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    expect(req.organizationContext).toBeUndefined();
  });

  it('attaches org-scoped context and enforces exact role permissions across all four roles', async () => {
    const { database } = createInMemoryRbacDatabase();
    const service = new RbacService(database);
    const guard = new RbacGuard(new Reflector(), service);

    const adminReq: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_ADMIN_ID, 'admin@acme.test'),
      headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID },
    };
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          adminReq,
          SampleProtectedController.prototype.adminOnly,
          SampleProtectedController,
        ),
      ),
    ).resolves.toBe(true);
    expect(adminReq.organizationContext).toMatchObject({
      organizationId: ORG_ACME_ID,
      organizationSlug: 'acme-qa-labs',
      userId: USER_ADMIN_ID,
      role: 'admin',
      source: 'header',
    });
    expect(adminReq.organizationId).toBe(ORG_ACME_ID);

    const devReq: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_DEV_ID, 'dev@acme.test'),
      headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID },
    };
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          devReq,
          SampleProtectedController.prototype.adminOnly,
          SampleProtectedController,
        ),
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          devReq,
          SampleProtectedController.prototype.devAndAdmin,
          SampleProtectedController,
        ),
      ),
    ).resolves.toBe(true);

    // Same user holds a lower role ('viewer') in another organization (tenant-scoped role!)
    const devInOtherOrgReq: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_DEV_ID, 'dev@acme.test'),
      headers: { [ORGANIZATION_ID_HEADER]: ORG_OTHER_ID },
    };
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          devInOtherOrgReq,
          SampleProtectedController.prototype.devAndAdmin,
          SampleProtectedController,
        ),
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          devInOtherOrgReq,
          SampleProtectedController.prototype.allMembers,
          SampleProtectedController,
        ),
      ),
    ).resolves.toBe(true);
    expect(devInOtherOrgReq.organizationContext?.role).toBe('viewer');

    const qaReq: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_QA_ID, 'qa@acme.test'),
      headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID },
    };
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          qaReq,
          SampleProtectedController.prototype.contributors,
          SampleProtectedController,
        ),
      ),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          qaReq,
          SampleProtectedController.prototype.devAndAdmin,
          SampleProtectedController,
        ),
      ),
    ).rejects.toThrow(ForbiddenException);

    const viewerReq: Partial<OrganizationScopedRequest> = {
      authSession: makeAuthSession(USER_VIEWER_ID, 'viewer@acme.test'),
      headers: { [ORGANIZATION_ID_HEADER]: ORG_ACME_ID },
    };
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          viewerReq,
          SampleProtectedController.prototype.allMembers,
          SampleProtectedController,
        ),
      ),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(
        createMockExecutionContext(
          viewerReq,
          SampleProtectedController.prototype.contributors,
          SampleProtectedController,
        ),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects unknown organization IDs with 403 and invalid role rows safely', async () => {
    const { database } = createInMemoryRbacDatabase([
      {
        membership_id: 'mem-bad',
        organization_id: ORG_ACME_ID,
        organization_name: 'Acme QA Labs',
        organization_slug: 'acme-qa-labs',
        user_id: USER_VIEWER_ID,
        role: 'invalid_role',
        created_at: new Date('2026-12-30T13:00:00.000Z'),
      },
    ]);
    const service = new RbacService(database);

    await expect(service.assertAccess(USER_VIEWER_ID, ORG_UNKNOWN_ID)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.assertAccess(USER_VIEWER_ID, ORG_ACME_ID)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('exposes live RBAC roles, user memberships, and context via RbacController on seeded data', async () => {
    const { database } = createInMemoryRbacDatabase();
    const service = new RbacService(database);
    const controller = new RbacController(service);

    const rolesMeta = controller.getRoles();
    expect(rolesMeta).toMatchObject({
      status: 'ok',
      roles: ['admin', 'developer', 'qa_engineer', 'viewer'],
      organizationHeader: 'x-organization-id',
      tenantIsolationEnforced: true,
    });

    const memberships = await controller.getMemberships({
      authSession: makeAuthSession(USER_DEV_ID, 'dev@acme.test'),
    } as unknown as OrganizationScopedRequest);
    expect(memberships.memberships).toHaveLength(2);
    expect(memberships.memberships.map((m) => ({ org: m.organizationId, role: m.role }))).toEqual([
      { org: ORG_ACME_ID, role: 'developer' },
      { org: ORG_OTHER_ID, role: 'viewer' },
    ]);

    const contextResp = controller.getContext({
      membershipId: 'mem-2',
      organizationId: ORG_ACME_ID,
      organizationName: 'Acme QA Labs',
      organizationSlug: 'acme-qa-labs',
      userId: USER_DEV_ID,
      role: 'developer',
      source: 'header',
    });
    expect(contextResp.allowed).toBe(true);
    expect(contextResp.organizationContext.role).toBe('developer');
  });
});
