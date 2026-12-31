import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../src/common/config';
import type { DatabaseService, ReleasableClient } from '../src/common/database';
import { hashSessionToken } from '../src/auth';
import { WorkerOrchestratorService } from '../src/execution/orchestrator';
import {
  InvitationsService,
  OrganizationsService,
  SubscriptionService,
} from '../src/organizations';

const TEST_SECRET = 'tenant-isolation-secret-with-at-least-32-characters';

const ORG_A_ID = '11111111-1111-4111-8111-111111111111';
const ORG_B_ID = '22222222-2222-4222-8222-222222222222';

const USER_ALICE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_DEV_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const USER_QA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const USER_VIEWER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_BOB_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const USER_INVITEE_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

const INV_ORG_B_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const INV_EXPIRED_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2';
const INV_REVOKED_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd3';
const JOB_ORG_B_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';

const RAW_EXPIRED_TOKEN = 'expired-invite-raw-token-0001';
const RAW_REVOKED_TOKEN = 'revoked-invite-raw-token-0001';

interface StoredUser {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  github_id: string | null;
}

interface StoredOrg {
  id: string;
  name: string;
  slug: string;
  created_at: Date;
  updated_at: Date;
}

interface StoredMember {
  id: string;
  organization_id: string;
  user_id: string;
  role: string;
  created_at: Date;
}

interface StoredInvitation {
  id: string;
  organization_id: string;
  email: string;
  role: string;
  status: string;
  token_hash: string;
  invited_by: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

interface StoredSubscription {
  organization_id: string;
  plan: string;
  status: string;
  billing_details: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface StoredJob {
  id: string;
  organization_id: string;
  created_by: string | null;
  kind: string;
  status: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  resource_limits: { memoryMb: number; cpus: number; pidsLimit: number };
  network_policy: string;
  timeout_ms: number;
  worker_id: string | null;
  attempts: number;
  max_attempts: number;
  started_at: Date | null;
  finished_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

function createSeededTenantDb() {
  let seq = 100;
  const users: StoredUser[] = [
    { id: USER_ALICE_ID, email: 'alice@orga.test', name: 'Alice Admin', avatar_url: null, github_id: 'gh-a1' },
    { id: USER_DEV_ID, email: 'dev@orga.test', name: 'Dana Dev', avatar_url: null, github_id: null },
    { id: USER_QA_ID, email: 'qa@orga.test', name: 'Quinn QA', avatar_url: null, github_id: null },
    { id: USER_VIEWER_ID, email: 'viewer@orga.test', name: 'Vera Viewer', avatar_url: null, github_id: null },
    { id: USER_BOB_ID, email: 'bob@orgb.test', name: 'Bob Admin B', avatar_url: null, github_id: 'gh-b1' },
    { id: USER_INVITEE_ID, email: 'newbie@example.com', name: 'New Teammate', avatar_url: null, github_id: null },
  ];

  const orgs: StoredOrg[] = [
    {
      id: ORG_A_ID,
      name: 'Org Alpha',
      slug: 'org-alpha',
      created_at: new Date('2026-12-01T00:00:00.000Z'),
      updated_at: new Date('2026-12-01T00:00:00.000Z'),
    },
    {
      id: ORG_B_ID,
      name: 'Org Beta',
      slug: 'org-beta',
      created_at: new Date('2026-12-02T00:00:00.000Z'),
      updated_at: new Date('2026-12-02T00:00:00.000Z'),
    },
  ];

  const members: StoredMember[] = [
    { id: 'm-1', organization_id: ORG_A_ID, user_id: USER_ALICE_ID, role: 'admin', created_at: new Date() },
    { id: 'm-2', organization_id: ORG_A_ID, user_id: USER_DEV_ID, role: 'developer', created_at: new Date() },
    { id: 'm-3', organization_id: ORG_A_ID, user_id: USER_QA_ID, role: 'qa_engineer', created_at: new Date() },
    { id: 'm-4', organization_id: ORG_A_ID, user_id: USER_VIEWER_ID, role: 'viewer', created_at: new Date() },
    { id: 'm-5', organization_id: ORG_B_ID, user_id: USER_BOB_ID, role: 'admin', created_at: new Date() },
  ];

  const invitations: StoredInvitation[] = [
    {
      id: INV_ORG_B_ID,
      organization_id: ORG_B_ID,
      email: 'someone@orgb.test',
      role: 'developer',
      status: 'pending',
      token_hash: hashSessionToken('orgb-invite-token-1234', TEST_SECRET),
      invited_by: USER_BOB_ID,
      expires_at: new Date(Date.now() + 3600_000),
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: INV_EXPIRED_ID,
      organization_id: ORG_A_ID,
      email: 'newbie@example.com',
      role: 'developer',
      status: 'pending',
      token_hash: hashSessionToken(RAW_EXPIRED_TOKEN, TEST_SECRET),
      invited_by: USER_ALICE_ID,
      expires_at: new Date(Date.now() - 3600_000),
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: INV_REVOKED_ID,
      organization_id: ORG_A_ID,
      email: 'newbie@example.com',
      role: 'viewer',
      status: 'revoked',
      token_hash: hashSessionToken(RAW_REVOKED_TOKEN, TEST_SECRET),
      invited_by: USER_ALICE_ID,
      expires_at: new Date(Date.now() + 3600_000),
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];

  const subscriptions: StoredSubscription[] = [
    {
      organization_id: ORG_A_ID,
      plan: 'startup',
      status: 'active',
      billing_details: { billingEmail: 'billing@orga.test' },
      created_at: new Date('2026-12-01T00:00:00.000Z'),
      updated_at: new Date('2026-12-01T00:00:00.000Z'),
    },
    {
      organization_id: ORG_B_ID,
      plan: 'enterprise',
      status: 'active',
      billing_details: { billingEmail: 'billing@orgb.test' },
      created_at: new Date('2026-12-02T00:00:00.000Z'),
      updated_at: new Date('2026-12-02T00:00:00.000Z'),
    },
  ];

  const jobs: StoredJob[] = [
    {
      id: JOB_ORG_B_ID,
      organization_id: ORG_B_ID,
      created_by: USER_BOB_ID,
      kind: 'pytest',
      status: 'queued',
      payload: { path: 'tests/' },
      result: null,
      error: null,
      resource_limits: { memoryMb: 512, cpus: 1, pidsLimit: 128 },
      network_policy: 'none',
      timeout_ms: 60000,
      worker_id: null,
      attempts: 0,
      max_attempts: 3,
      started_at: null,
      finished_at: null,
      created_at: new Date('2026-12-10T00:00:00.000Z'),
      updated_at: new Date('2026-12-10T00:00:00.000Z'),
    },
  ];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const orgId = values[0];
      const userId = values[1];
      const m = members.find((row) => row.organization_id === orgId && row.user_id === userId);
      const org = orgs.find((o) => o.id === orgId);
      return makeResult((m && org ? [{ role: m.role }] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT slug FROM organizations WHERE LOWER(slug)')) {
      const found = orgs.find((o) => o.slug.toLowerCase() === String(values[0]).toLowerCase());
      return makeResult((found ? [{ slug: found.slug }] : []) as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO organizations (name, slug)')) {
      const slug = String(values[1]);
      if (orgs.some((o) => o.slug.toLowerCase() === slug.toLowerCase())) {
        const err = new Error('duplicate slug') as Error & { code: string };
        err.code = '23505';
        throw err;
      }
      const org: StoredOrg = {
        id: `99999999-9999-4999-8999-${String(++seq).padStart(12, '0')}`,
        name: String(values[0]),
        slug,
        created_at: new Date(),
        updated_at: new Date(),
      };
      orgs.push(org);
      return makeResult([org] as unknown as T[]);
    }

    if (sql.startsWith("INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'admin')")) {
      members.push({
        id: `m-${++seq}`,
        organization_id: String(values[0]),
        user_id: String(values[1]),
        role: 'admin',
        created_at: new Date(),
      });
      return makeResult([]);
    }

    if (sql.startsWith('INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, $3)')) {
      members.push({
        id: `m-${++seq}`,
        organization_id: String(values[0]),
        user_id: String(values[1]),
        role: String(values[2]),
        created_at: new Date(),
      });
      return makeResult([]);
    }

    if (sql.startsWith("INSERT INTO subscriptions (organization_id, plan, status) VALUES ($1, 'free', 'active')")) {
      if (!subscriptions.some((s) => s.organization_id === values[0])) {
        subscriptions.push({
          organization_id: String(values[0]),
          plan: 'free',
          status: 'active',
          billing_details: {},
          created_at: new Date(),
          updated_at: new Date(),
        });
      }
      return makeResult([]);
    }

    if (sql.includes('FROM organization_members om INNER JOIN organizations o ON o.id = om.organization_id LEFT JOIN subscriptions s')) {
      const userId = values[0];
      const rows = members
        .filter((m) => m.user_id === userId)
        .map((m) => {
          const o = orgs.find((org) => org.id === m.organization_id)!;
          const s = subscriptions.find((sub) => sub.organization_id === o.id);
          return {
            id: o.id,
            name: o.name,
            slug: o.slug,
            role: m.role,
            plan: s?.plan ?? 'free',
            member_count: members.filter((mm) => mm.organization_id === o.id).length,
            created_at: o.created_at,
            updated_at: o.updated_at,
          };
        });
      return makeResult(rows as unknown as T[]);
    }

    if (sql.includes('FROM organizations o INNER JOIN organization_members om ON om.organization_id = o.id AND om.user_id = $2')) {
      const orgId = values[0];
      const userId = values[1];
      const m = members.find((row) => row.organization_id === orgId && row.user_id === userId);
      const o = orgs.find((org) => org.id === orgId);
      if (!m || !o) return makeResult([]);
      const s = subscriptions.find((sub) => sub.organization_id === o.id);
      return makeResult([
        {
          id: o.id,
          name: o.name,
          slug: o.slug,
          role: m.role,
          plan: s?.plan ?? 'free',
          member_count: members.filter((mm) => mm.organization_id === o.id).length,
          created_at: o.created_at,
          updated_at: o.updated_at,
        },
      ] as unknown as T[]);
    }

    if (sql.includes('FROM organization_members om INNER JOIN users u ON u.id = om.user_id WHERE om.organization_id = $1 AND LOWER(u.email) = LOWER($2)')) {
      const orgId = values[0];
      const email = String(values[1]).toLowerCase();
      const found = members.find((m) => {
        const u = users.find((user) => user.id === m.user_id);
        return m.organization_id === orgId && u && u.email.toLowerCase() === email;
      });
      return makeResult((found ? [{ id: found.id }] : []) as unknown as T[]);
    }

    if (sql.includes('FROM organization_members om INNER JOIN users u ON u.id = om.user_id WHERE om.organization_id = $1')) {
      const orgId = values[0];
      const rows = members
        .filter((m) => m.organization_id === orgId)
        .map((m) => {
          const u = users.find((user) => user.id === m.user_id)!;
          return {
            membership_id: m.id,
            user_id: u.id,
            name: u.name,
            email: u.email,
            role: m.role,
            avatar_url: u.avatar_url,
            github_id: u.github_id,
            created_at: m.created_at,
          };
        });
      return makeResult(rows as unknown as T[]);
    }

    if (sql.startsWith('SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2')) {
      const m = members.find((row) => row.organization_id === values[0] && row.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }

    if (sql.startsWith("SELECT COUNT(*)::int AS count FROM organization_members WHERE organization_id = $1 AND role = 'admin'")) {
      const count = members.filter((m) => m.organization_id === values[0] && m.role === 'admin').length;
      return makeResult([{ count }] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE organization_members SET role = $3')) {
      const m = members.find((row) => row.organization_id === values[0] && row.user_id === values[1]);
      if (!m) return makeResult([]);
      m.role = String(values[2]);
      return makeResult([{ role: m.role }] as unknown as T[]);
    }

    if (sql.startsWith('DELETE FROM organization_members WHERE organization_id = $1 AND user_id = $2')) {
      const idx = members.findIndex((row) => row.organization_id === values[0] && row.user_id === values[1]);
      if (idx >= 0) members.splice(idx, 1);
      return makeResult([]);
    }

    if (sql.startsWith("UPDATE invitations SET status = 'expired'")) {
      for (const inv of invitations) {
        if (inv.status === 'pending' && inv.expires_at.getTime() <= Date.now()) {
          inv.status = 'expired';
        }
      }
      return makeResult([]);
    }

    if (sql.startsWith('SELECT id FROM invitations WHERE organization_id = $1 AND LOWER(email) = LOWER($2)')) {
      const found = invitations.find(
        (i) =>
          i.organization_id === values[0] &&
          i.email.toLowerCase() === String(values[1]).toLowerCase() &&
          i.status === 'pending' &&
          i.expires_at.getTime() > Date.now(),
      );
      return makeResult((found ? [{ id: found.id }] : []) as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO invitations')) {
      const inv: StoredInvitation = {
        id: `dddddddd-dddd-4ddd-8ddd-${String(++seq).padStart(12, '0')}`,
        organization_id: String(values[0]),
        email: String(values[1]),
        role: String(values[2]),
        status: 'pending',
        token_hash: String(values[3]),
        invited_by: String(values[4]),
        expires_at: new Date(String(values[5])),
        created_at: new Date(),
        updated_at: new Date(),
      };
      invitations.push(inv);
      return makeResult([inv] as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at FROM invitations WHERE organization_id = $1')) {
      const rows = invitations.filter((i) => i.organization_id === values[0]);
      return makeResult(rows as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at FROM invitations WHERE id = $1 AND organization_id = $2')) {
      const found = invitations.find((i) => i.id === values[0] && i.organization_id === values[1]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith("UPDATE invitations SET status = 'revoked'")) {
      const found = invitations.find((i) => i.id === values[0] && i.organization_id === values[1]);
      if (!found) return makeResult([]);
      found.status = 'revoked';
      return makeResult([found] as unknown as T[]);
    }

    if (sql.includes('FROM invitations i INNER JOIN organizations o ON o.id = i.organization_id WHERE i.token_hash = $1')) {
      const found = invitations.find((i) => i.token_hash === values[0]);
      if (!found) return makeResult([]);
      const org = orgs.find((o) => o.id === found.organization_id)!;
      return makeResult([{ ...found, organization_name: org.name, organization_slug: org.slug }] as unknown as T[]);
    }

    if (sql.includes('FROM invitations i INNER JOIN organizations o ON o.id = i.organization_id WHERE i.id = $1')) {
      const found = invitations.find((i) => i.id === values[0]);
      if (!found) return makeResult([]);
      const org = orgs.find((o) => o.id === found.organization_id)!;
      return makeResult([{ ...found, organization_name: org.name, organization_slug: org.slug }] as unknown as T[]);
    }

    if (sql.startsWith('SELECT id FROM organization_members WHERE organization_id = $1 AND user_id = $2')) {
      const found = members.find((m) => m.organization_id === values[0] && m.user_id === values[1]);
      return makeResult((found ? [{ id: found.id }] : []) as unknown as T[]);
    }

    if (sql.startsWith("UPDATE invitations SET status = 'accepted'")) {
      const found = invitations.find((i) => i.id === values[0]);
      if (found) found.status = 'accepted';
      return makeResult([]);
    }

    if (sql.startsWith('SELECT organization_id, plan, status, billing_details, created_at, updated_at FROM subscriptions')) {
      const found = subscriptions.find((s) => s.organization_id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO subscriptions (organization_id, plan, status, billing_details)')) {
      const orgId = String(values[0]);
      const plan = String(values[1]);
      const status = String(values[2]);
      const billing = JSON.parse(String(values[3])) as Record<string, unknown>;
      const existing = subscriptions.find((s) => s.organization_id === orgId);
      if (existing) {
        existing.plan = plan;
        existing.status = status;
        existing.billing_details = { ...existing.billing_details, ...billing };
        existing.updated_at = new Date();
        return makeResult([existing] as unknown as T[]);
      }
      const created: StoredSubscription = {
        organization_id: orgId,
        plan,
        status,
        billing_details: billing,
        created_at: new Date(),
        updated_at: new Date(),
      };
      subscriptions.push(created);
      return makeResult([created] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO worker_jobs')) {
      const job: StoredJob = {
        id: `eeeeeeee-eeee-4eee-8eee-${String(++seq).padStart(12, '0')}`,
        organization_id: String(values[0]),
        created_by: String(values[1]),
        kind: String(values[2]),
        status: 'queued',
        payload: JSON.parse(String(values[3])) as Record<string, unknown>,
        resource_limits: JSON.parse(String(values[4])) as { memoryMb: number; cpus: number; pidsLimit: number },
        network_policy: String(values[5]),
        timeout_ms: Number(values[6]),
        max_attempts: Number(values[7]),
        result: null,
        error: null,
        worker_id: null,
        attempts: 0,
        started_at: null,
        finished_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      jobs.push(job);
      return makeResult([job] as unknown as T[]);
    }

    if (sql.startsWith('SELECT * FROM worker_jobs WHERE organization_id = $1')) {
      return makeResult(jobs.filter((j) => j.organization_id === values[0]) as unknown as T[]);
    }

    if (sql.startsWith('SELECT * FROM worker_jobs WHERE id = $1 AND organization_id = $2')) {
      const found = jobs.find((j) => j.id === values[0] && j.organization_id === values[1]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith("UPDATE worker_jobs SET status = 'cancelled'")) {
      const found = jobs.find((j) => j.id === values[0] && j.organization_id === values[1]);
      if (!found) return makeResult([]);
      found.status = 'cancelled';
      found.finished_at = new Date();
      return makeResult([found] as unknown as T[]);
    }

    throw new Error(`Unhandled SQL in tenant-isolation fake DB: ${sql}`);
  };

  const client: ReleasableClient = { query, release: () => undefined };
  const service = {
    query,
    withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
  } as unknown as DatabaseService;

  return { service, orgs, members, invitations, subscriptions, jobs };
}

describe('Cross-organization tenant isolation & RBAC (T028)', () => {
  const config = new ConfigService<EnvConfig, true>({
    SESSION_SECRET: TEST_SECRET,
    WORKER_MEMORY_MB: 512,
    WORKER_TIMEOUT_MS: 300000,
  } as EnvConfig);

  function buildFixture() {
    const db = createSeededTenantDb();
    const orgs = new OrganizationsService(db.service);
    const invitations = new InvitationsService(db.service, config, orgs);
    const subscription = new SubscriptionService(db.service, orgs);
    const orchestrator = new WorkerOrchestratorService(db.service, config, orgs);
    return { db, orgs, invitations, subscription, orchestrator };
  }

  it('returns only organizations the caller belongs to', async () => {
    const { orgs } = buildFixture();

    const aliceOrgs = await orgs.listOrganizations(USER_ALICE_ID);
    expect(aliceOrgs.organizations.map((o) => o.orgId)).toEqual([ORG_A_ID]);

    const bobOrgs = await orgs.listOrganizations(USER_BOB_ID);
    expect(bobOrgs.organizations.map((o) => o.orgId)).toEqual([ORG_B_ID]);
  });

  it('returns 404 when Alice accesses any Org B resource (org, members, invitations, subscription, worker jobs)', async () => {
    const { orgs, invitations, subscription, orchestrator } = buildFixture();

    await expect(orgs.getOrganization(USER_ALICE_ID, ORG_B_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(orgs.listMembers(USER_ALICE_ID, ORG_B_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      orgs.updateMemberRole(USER_ALICE_ID, ORG_B_ID, USER_BOB_ID, { role: 'viewer' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invitations.createInvitation(USER_ALICE_ID, ORG_B_ID, {
        email: 'intruder@example.com',
        role: 'admin',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invitations.listOrganizationInvitations(USER_ALICE_ID, ORG_B_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invitations.revokeInvitation(USER_ALICE_ID, ORG_B_ID, INV_ORG_B_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(subscription.getSubscription(USER_ALICE_ID, ORG_B_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      subscription.updateSubscription(USER_ALICE_ID, ORG_B_ID, { plan: 'free' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(orchestrator.listJobs(USER_ALICE_ID, ORG_B_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      orchestrator.getJob(USER_ALICE_ID, ORG_B_ID, JOB_ORG_B_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      orchestrator.cancelJob(USER_ALICE_ID, ORG_B_ID, JOB_ORG_B_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 400 for malformed UUID org identifiers', async () => {
    const { orgs } = buildFixture();
    await expect(orgs.getOrganization(USER_ALICE_ID, 'not-a-uuid')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('enforces admin-only permissions inside own organization (403 for developer, qa_engineer, viewer)', async () => {
    const { orgs, invitations, subscription } = buildFixture();

    for (const nonAdminId of [USER_DEV_ID, USER_QA_ID, USER_VIEWER_ID]) {
      await expect(
        orgs.updateMemberRole(nonAdminId, ORG_A_ID, USER_VIEWER_ID, { role: 'developer' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        invitations.createInvitation(nonAdminId, ORG_A_ID, {
          email: 'other@example.com',
          role: 'viewer',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        subscription.updateSubscription(nonAdminId, ORG_A_ID, { plan: 'agency' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('creates an org assigning creator as admin, updates roles, and prevents demoting last admin', async () => {
    const { orgs } = buildFixture();

    const created = await orgs.createOrganization(USER_INVITEE_ID, { name: 'New Team Labs' });
    expect(created.role).toBe('admin');
    expect(created.plan).toBe('free');

    await expect(
      orgs.updateMemberRole(USER_ALICE_ID, ORG_A_ID, USER_ALICE_ID, { role: 'developer' }),
    ).rejects.toBeInstanceOf(ConflictException);

    const updated = await orgs.updateMemberRole(USER_ALICE_ID, ORG_A_ID, USER_DEV_ID, {
      role: 'QA Engineer',
    });
    expect(updated.role).toBe('qa_engineer');
  });

  it('supports invitation creation, acceptance with exact role, and rejects expired or revoked invites', async () => {
    const { invitations, orgs } = buildFixture();

    const created = await invitations.createInvitation(USER_ALICE_ID, ORG_A_ID, {
      email: 'newbie@example.com',
      role: 'QA Engineer',
    });
    expect(created.role).toBe('qa_engineer');
    expect(created.status).toBe('pending');
    expect(created.token.length).toBeGreaterThan(20);

    // Expired & revoked invitations must be rejected (410 Gone)
    await expect(
      invitations.acceptByToken(
        { id: USER_INVITEE_ID, email: 'newbie@example.com' },
        { token: RAW_EXPIRED_TOKEN },
      ),
    ).rejects.toBeInstanceOf(GoneException);
    await expect(
      invitations.acceptByToken(
        { id: USER_INVITEE_ID, email: 'newbie@example.com' },
        { token: RAW_REVOKED_TOKEN },
      ),
    ).rejects.toBeInstanceOf(GoneException);

    // Wrong email cannot accept
    await expect(
      invitations.acceptByToken(
        { id: USER_BOB_ID, email: 'bob@orgb.test' },
        { token: created.token },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Correct invitee accepts and receives exact role
    const accepted = await invitations.acceptByToken(
      { id: USER_INVITEE_ID, email: 'newbie@example.com' },
      { token: created.token },
    );
    expect(accepted.role).toBe('qa_engineer');
    expect(accepted.organizationId).toBe(ORG_A_ID);

    const members = await orgs.listMembers(USER_ALICE_ID, ORG_A_ID);
    const newbieMember = members.members.find((m) => m.userId === USER_INVITEE_ID);
    expect(newbieMember?.role).toBe('qa_engineer');
  });

  it('enforces subscription plan access and worker job role/secret controls', async () => {
    const { subscription, orchestrator } = buildFixture();

    const current = await subscription.getSubscription(USER_VIEWER_ID, ORG_A_ID);
    expect(current.plan).toBe('startup');

    const updated = await subscription.updateSubscription(USER_ALICE_ID, ORG_A_ID, {
      plan: 'agency',
      billingEmail: 'finance@orga.test',
    });
    expect(updated.plan).toBe('agency');
    expect(updated.billingDetails.billingEmail).toBe('finance@orga.test');

    // Viewer cannot enqueue worker jobs
    await expect(
      orchestrator.enqueueJob(USER_VIEWER_ID, ORG_A_ID, { kind: 'vitest' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Developer can enqueue; limits are capped and secret keys stripped from payload
    const job = await orchestrator.enqueueJob(USER_DEV_ID, ORG_A_ID, {
      kind: 'vitest',
      payload: {
        suite: 'auth',
        API_KEY: 'should-be-stripped',
        nested: { safe: true, password: 'hidden' },
      },
      resourceLimits: { memoryMb: 4096, cpus: 1, pidsLimit: 128 },
      timeoutMs: 900000,
      networkPolicy: 'none',
    });
    expect(job.resourceLimits.memoryMb).toBe(512);
    expect(job.timeoutMs).toBe(300000);
    expect(job.payload).toEqual({ suite: 'auth', nested: { safe: true } });

    const cancelled = await orchestrator.cancelJob(USER_DEV_ID, ORG_A_ID, job.jobId);
    expect(cancelled.status).toBe('cancelled');
  });
});
