import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QueryResult, QueryResultRow } from 'pg';
import type { EnvConfig } from '../common/config';
import type { DatabaseService, ReleasableClient } from '../common/database';
import { OrganizationsService } from '../organizations';
import { updateSubscriptionSchema } from '../organizations/organizations.schemas';
import { GithubInstallationsService } from './github-installations.service';
import { getGithubPermissionsManifest } from './github-permissions';
import { GithubRepositoriesService } from './github-repositories.service';
import { GithubSyncService, parseGithubWebhookPayload } from './sync';
import {
  computeGithubWebhookSignature,
  GithubWebhookService,
  verifyGithubWebhookSignature,
} from './webhooks';

const ORG_A_ID = '11111111-1111-4111-8111-111111111111';
const ORG_B_ID = '22222222-2222-4222-8222-222222222222';
const USER_ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_VIEWER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const USER_ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const WEBHOOK_SECRET = 'test-github-webhook-secret-value-12345';
const SESSION_SECRET = 'test-session-secret-with-at-least-32-characters';

function makeResult<T extends QueryResultRow = QueryResultRow>(rows: T[]): QueryResult<T> {
  return { rows, command: 'SELECT', rowCount: rows.length, oid: 0, fields: [] };
}

interface StoredInstallation {
  id: string;
  organization_id: string;
  github_installation_id: string;
  account_login: string;
  account_type: string;
  status: string;
  installed_by: string | null;
  permissions: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface StoredRepo {
  id: string;
  organization_id: string;
  installation_id: string | null;
  github_repo_id: string | null;
  owner: string;
  name: string;
  full_name: string;
  default_branch: string;
  selected_branches: string[];
  is_selected: boolean;
  is_private: boolean;
  sync_status: string;
  sync_error: string | null;
  last_synced_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface StoredEvent {
  id: string;
  organization_id: string;
  repository_id: string;
  delivery_id: string;
  event_type: string;
  action: string | null;
  branch: string | null;
  commit_sha: string | null;
  commit_message: string | null;
  author_name: string | null;
  pr_number: number | null;
  pr_title: string | null;
  changed_files: string[];
  commits: unknown[];
  payload: unknown;
  received_at: Date;
}

interface StoredDelivery {
  delivery_id: string;
  event_type: string;
  organization_id: string | null;
  repository_id: string | null;
  signature_valid: boolean;
  status: string;
  payload_hash: string;
}

function createFakeGithubDb() {
  let seq = 1;
  const members = [
    { organization_id: ORG_A_ID, user_id: USER_ADMIN_A, role: 'admin' },
    { organization_id: ORG_A_ID, user_id: USER_VIEWER_A, role: 'viewer' },
    { organization_id: ORG_B_ID, user_id: USER_ADMIN_B, role: 'admin' },
  ];
  const installations: StoredInstallation[] = [
    {
      id: '33333333-3333-4333-8333-333333333301',
      organization_id: ORG_B_ID,
      github_installation_id: 'gh-inst-b',
      account_login: 'org-beta',
      account_type: 'Organization',
      status: 'active',
      installed_by: USER_ADMIN_B,
      permissions: { contents: 'read' },
      created_at: new Date('2026-12-01T00:00:00.000Z'),
      updated_at: new Date('2026-12-01T00:00:00.000Z'),
    },
  ];
  const repositories: StoredRepo[] = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      organization_id: ORG_A_ID,
      installation_id: null,
      github_repo_id: '1001',
      owner: 'org-alpha',
      name: 'web-app',
      full_name: 'org-alpha/web-app',
      default_branch: 'main',
      selected_branches: ['main', 'develop'],
      is_selected: true,
      is_private: true,
      sync_status: 'synced',
      sync_error: null,
      last_synced_at: new Date('2026-12-10T00:00:00.000Z'),
      created_at: new Date('2026-12-01T00:00:00.000Z'),
      updated_at: new Date('2026-12-10T00:00:00.000Z'),
    },
    {
      id: '44444444-4444-4444-8444-444444444402',
      organization_id: ORG_B_ID,
      installation_id: installations[0].id,
      github_repo_id: '2002',
      owner: 'org-beta',
      name: 'secret-api',
      full_name: 'org-beta/secret-api',
      default_branch: 'main',
      selected_branches: ['main'],
      is_selected: true,
      is_private: true,
      sync_status: 'idle',
      sync_error: null,
      last_synced_at: null,
      created_at: new Date('2026-12-02T00:00:00.000Z'),
      updated_at: new Date('2026-12-02T00:00:00.000Z'),
    },
  ];
  const events: StoredEvent[] = [
    {
      id: '55555555-5555-4555-8555-555555555501',
      organization_id: ORG_A_ID,
      repository_id: repositories[0].id,
      delivery_id: 'seed-delivery-1',
      event_type: 'push',
      action: null,
      branch: 'main',
      commit_sha: 'abc1234567890',
      commit_message: 'Initial seed commit',
      author_name: 'Alice',
      pr_number: null,
      pr_title: null,
      changed_files: ['src/index.ts'],
      commits: [],
      payload: {},
      received_at: new Date('2026-12-10T00:00:00.000Z'),
    },
  ];
  const deliveries: StoredDelivery[] = [];
  const branches: Array<{
    id: string;
    organization_id: string;
    repository_id: string;
    name: string;
    head_sha: string | null;
    is_default: boolean;
    last_synced_at: Date;
  }> = [];
  const commits: Array<{
    id: string;
    organization_id: string;
    repository_id: string;
    sha: string;
    branch: string | null;
    message: string;
    author_name: string | null;
    committed_at: Date | null;
    added_files: string[];
    modified_files: string[];
    removed_files: string[];
    changed_files: string[];
  }> = [];
  const syncRuns: Array<Record<string, unknown>> = [];

  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> => {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT om.role FROM organization_members om')) {
      const m = members.find((row) => row.organization_id === values[0] && row.user_id === values[1]);
      return makeResult((m ? [{ role: m.role }] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, github_installation_id')) {
      return makeResult(
        installations.filter((i) => i.organization_id === values[0]) as unknown as T[],
      );
    }

    if (sql.startsWith('INSERT INTO github_installations')) {
      const orgId = String(values[0]);
      const ghId = String(values[1]);
      const existing = installations.find(
        (i) => i.organization_id === orgId && i.github_installation_id === ghId,
      );
      if (existing) {
        existing.account_login = String(values[2]);
        existing.account_type = String(values[3]);
        existing.status = String(values[4]);
        existing.updated_at = new Date();
        return makeResult([existing] as unknown as T[]);
      }
      const created: StoredInstallation = {
        id: `33333333-3333-4333-8333-${String(++seq).padStart(12, '0')}`,
        organization_id: orgId,
        github_installation_id: ghId,
        account_login: String(values[2]),
        account_type: String(values[3]),
        status: String(values[4]),
        installed_by: String(values[5]),
        permissions: JSON.parse(String(values[6])) as Record<string, unknown>,
        created_at: new Date(),
        updated_at: new Date(),
      };
      installations.push(created);
      return makeResult([created] as unknown as T[]);
    }

    if (sql.startsWith('SELECT id FROM github_installations WHERE id = $1 AND organization_id = $2')) {
      const found = installations.find((i) => i.id === values[0] && i.organization_id === values[1]);
      return makeResult((found ? [{ id: found.id }] : []) as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, installation_id, github_repo_id')) {
      if (sql.includes('WHERE organization_id = $1')) {
        return makeResult(
          repositories.filter((r) => r.organization_id === values[0]) as unknown as T[],
        );
      }
      if (sql.includes('WHERE id = $1 AND organization_id = $2')) {
        const found = repositories.find((r) => r.id === values[0] && r.organization_id === values[1]);
        return makeResult((found ? [found] : []) as unknown as T[]);
      }
      if (sql.includes('WHERE id = $1 LIMIT 1')) {
        const found = repositories.find((r) => r.id === values[0]);
        return makeResult((found ? [found] : []) as unknown as T[]);
      }
    }

    if (sql.startsWith('INSERT INTO repositories')) {
      const orgId = String(values[0]);
      const fullName = String(values[5]);
      const existing = repositories.find(
        (r) => r.organization_id === orgId && r.full_name.toLowerCase() === fullName.toLowerCase(),
      );
      if (existing) {
        existing.default_branch = String(values[6]);
        existing.selected_branches = JSON.parse(String(values[7])) as string[];
        existing.is_selected = Boolean(values[8]);
        existing.is_private = Boolean(values[9]);
        existing.updated_at = new Date();
        return makeResult([existing] as unknown as T[]);
      }
      const created: StoredRepo = {
        id: `44444444-4444-4444-8444-${String(++seq).padStart(12, '0')}`,
        organization_id: orgId,
        installation_id: (values[1] as string | null) ?? null,
        github_repo_id: (values[2] as string | null) ?? null,
        owner: String(values[3]),
        name: String(values[4]),
        full_name: fullName,
        default_branch: String(values[6]),
        selected_branches: JSON.parse(String(values[7])) as string[],
        is_selected: Boolean(values[8]),
        is_private: Boolean(values[9]),
        sync_status: 'pending',
        sync_error: null,
        last_synced_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      repositories.push(created);
      return makeResult([created] as unknown as T[]);
    }

    if (sql.startsWith('UPDATE repositories SET default_branch = $3')) {
      const repo = repositories.find((r) => r.id === values[0] && r.organization_id === values[1]);
      if (!repo) return makeResult([]);
      repo.default_branch = String(values[2]);
      repo.selected_branches = JSON.parse(String(values[3])) as string[];
      repo.is_selected = Boolean(values[4]);
      repo.sync_status = String(values[5]);
      repo.sync_error = (values[6] as string | null) ?? null;
      repo.updated_at = new Date();
      return makeResult([repo] as unknown as T[]);
    }

    if (sql.startsWith('DELETE FROM repositories WHERE id = $1 AND organization_id = $2')) {
      const idx = repositories.findIndex((r) => r.id === values[0] && r.organization_id === values[1]);
      if (idx < 0) return makeResult([]);
      const [removed] = repositories.splice(idx, 1);
      return makeResult([{ id: removed.id }] as unknown as T[]);
    }

    if (sql.startsWith('SELECT delivery_id, repository_id FROM webhook_deliveries WHERE delivery_id = $1')) {
      const found = deliveries.find((d) => d.delivery_id === values[0]);
      return makeResult((found ? [found] : []) as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO webhook_deliveries')) {
      if (!deliveries.some((d) => d.delivery_id === values[0])) {
        deliveries.push({
          delivery_id: String(values[0]),
          event_type: String(values[1]),
          organization_id: (values[2] as string | null) ?? null,
          repository_id: (values[3] as string | null) ?? null,
          signature_valid: true,
          status: String(values[4]),
          payload_hash: String(values[5]),
        });
      }
      return makeResult([]);
    }

    if (sql.startsWith('SELECT id, organization_id FROM repositories WHERE')) {
      const fullName = values[0] ? String(values[0]).toLowerCase() : null;
      const ghRepoId = values[1] ? String(values[1]) : null;
      const found = repositories.find(
        (r) =>
          (fullName && r.full_name.toLowerCase() === fullName) ||
          (ghRepoId && r.github_repo_id === ghRepoId),
      );
      return makeResult(
        (found ? [{ id: found.id, organization_id: found.organization_id }] : []) as unknown as T[],
      );
    }

    if (sql.startsWith('INSERT INTO repository_events')) {
      const deliveryId = String(values[2]);
      const repoId = String(values[1]);
      if (events.some((e) => e.delivery_id === deliveryId && e.repository_id === repoId)) {
        return makeResult([]);
      }
      const ev: StoredEvent = {
        id: `55555555-5555-4555-8555-${String(++seq).padStart(12, '0')}`,
        organization_id: String(values[0]),
        repository_id: repoId,
        delivery_id: deliveryId,
        event_type: String(values[3]),
        action: (values[4] as string | null) ?? null,
        branch: (values[5] as string | null) ?? null,
        commit_sha: (values[6] as string | null) ?? null,
        commit_message: (values[7] as string | null) ?? null,
        author_name: (values[8] as string | null) ?? null,
        pr_number: (values[9] as number | null) ?? null,
        pr_title: (values[10] as string | null) ?? null,
        changed_files: JSON.parse(String(values[11])) as string[],
        commits: JSON.parse(String(values[12])) as unknown[],
        payload: JSON.parse(String(values[13])) as unknown,
        received_at: new Date(),
      };
      events.unshift(ev);
      return makeResult([{ id: ev.id }] as unknown as T[]);
    }

    if (sql.startsWith("UPDATE repositories SET sync_status = 'synced', sync_error = NULL, selected_branches")) {
      const repo = repositories.find((r) => r.id === values[0] && r.organization_id === values[1]);
      if (repo) {
        repo.sync_status = 'synced';
        repo.selected_branches = JSON.parse(String(values[2])) as string[];
        repo.last_synced_at = new Date();
      }
      return makeResult((repo ? [repo] : []) as unknown as T[]);
    }

    if (sql.startsWith("UPDATE repositories SET sync_status = 'synced'")) {
      const repo = repositories.find((r) => r.id === values[0] && r.organization_id === values[1]);
      if (repo) {
        repo.sync_status = 'synced';
        repo.sync_error = null;
        repo.last_synced_at = new Date();
      }
      return makeResult([]);
    }

    if (sql.startsWith('SELECT id, organization_id, repository_id, delivery_id, event_type')) {
      const repoId = String(values[0]);
      const orgId = String(values[1]);
      let filtered = events.filter((e) => e.repository_id === repoId && e.organization_id === orgId);
      if (sql.includes('event_type = $3')) {
        filtered = filtered.filter((e) => e.event_type === values[2]);
      }
      if (sql.includes('branch = $3')) {
        filtered = filtered.filter((e) => e.branch === values[2]);
      } else if (sql.includes('branch = $4')) {
        filtered = filtered.filter((e) => e.branch === values[3]);
      }
      return makeResult(filtered as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO repository_branches')) {
      const existing = branches.find(
        (b) => b.repository_id === values[1] && b.name === values[2],
      );
      if (existing) {
        existing.head_sha = (values[3] as string | null) ?? existing.head_sha;
        existing.is_default = Boolean(values[4]);
        existing.last_synced_at = new Date();
        return makeResult([existing] as unknown as T[]);
      }
      const row = {
        id: `b1111111-1111-4111-8111-${String(++seq).padStart(12, '0')}`,
        organization_id: String(values[0]),
        repository_id: String(values[1]),
        name: String(values[2]),
        head_sha: (values[3] as string | null) ?? null,
        is_default: Boolean(values[4]),
        last_synced_at: new Date(),
      };
      branches.push(row);
      return makeResult([row] as unknown as T[]);
    }

    if (sql.startsWith('INSERT INTO repository_commits')) {
      const existing = commits.find((c) => c.repository_id === values[1] && c.sha === values[2]);
      if (!existing) {
        commits.push({
          id: `c1111111-1111-4111-8111-${String(++seq).padStart(12, '0')}`,
          organization_id: String(values[0]),
          repository_id: String(values[1]),
          sha: String(values[2]),
          branch: (values[3] as string | null) ?? null,
          message: String(values[4]),
          author_name: (values[5] as string | null) ?? null,
          committed_at: values[6] ? new Date(String(values[6])) : null,
          added_files: JSON.parse(String(values[7])) as string[],
          modified_files: JSON.parse(String(values[8])) as string[],
          removed_files: JSON.parse(String(values[9])) as string[],
          changed_files: JSON.parse(String(values[10])) as string[],
        });
      }
      return makeResult([]);
    }

    if (sql.startsWith('INSERT INTO repository_sync_runs')) {
      const row = {
        id: `d1111111-1111-4111-8111-${String(++seq).padStart(12, '0')}`,
        organization_id: String(values[0]),
        repository_id: String(values[1]),
        triggered_by: String(values[2]),
        trigger_type: String(values[3]),
        status: 'synced',
        branches_synced: Number(values[4]),
        commits_synced: Number(values[5]),
        error: null,
        started_at: new Date(),
        finished_at: new Date(),
      };
      syncRuns.unshift(row);
      return makeResult([row] as unknown as T[]);
    }

    if (sql.startsWith('SELECT id, organization_id, repository_id, name, head_sha, is_default')) {
      return makeResult(
        branches.filter((b) => b.repository_id === values[0] && b.organization_id === values[1]) as unknown as T[],
      );
    }

    if (sql.startsWith('SELECT id, organization_id, repository_id, sha, branch, message')) {
      return makeResult(
        commits.filter((c) => c.repository_id === values[0] && c.organization_id === values[1]) as unknown as T[],
      );
    }

    if (sql.startsWith('SELECT id, organization_id, repository_id, triggered_by, trigger_type')) {
      return makeResult(
        syncRuns.filter((r) => r.repository_id === values[0] && r.organization_id === values[1]) as unknown as T[],
      );
    }

    throw new Error(`Unhandled SQL in github-integration.spec: ${sql}`);
  };

  const client: ReleasableClient = { query, release: () => undefined };
  const service = {
    query,
    withTransaction: async <T>(fn: (c: ReleasableClient) => Promise<T>) => fn(client),
  } as unknown as DatabaseService;

  return { service, installations, repositories, events, deliveries };
}

function buildConfig(overrides: Partial<EnvConfig> = {}) {
  return new ConfigService<EnvConfig, true>({
    SESSION_SECRET,
    API_PREFIX: 'api/v1',
    GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ...overrides,
  } as EnvConfig);
}

describe('GitHub integration, webhooks, sync & isolation (T030-T035)', () => {
  it('returns install flow details for unconfigured, github_app, and oauth modes (T030)', async () => {
    const db = createFakeGithubDb();
    const orgs = new OrganizationsService(db.service);

    const unconfigured = new GithubInstallationsService(db.service, buildConfig(), orgs);
    const res1 = await unconfigured.getInstallFlow(USER_ADMIN_A, { orgId: ORG_A_ID });
    expect(res1.configured).toBe(false);
    expect(res1.mode).toBe('unconfigured');
    expect(res1.state).toBeTruthy();

    const appConfigured = new GithubInstallationsService(
      db.service,
      buildConfig({ GITHUB_APP_SLUG: 'teatpilot-bot' }),
      orgs,
    );
    const res2 = await appConfigured.getInstallFlow(USER_ADMIN_A, { orgId: ORG_A_ID });
    expect(res2.configured).toBe(true);
    expect(res2.mode).toBe('github_app');
    expect(res2.installUrl).toContain('https://github.com/apps/teatpilot-bot/installations/new');

    const oauthConfigured = new GithubInstallationsService(
      db.service,
      buildConfig({ GITHUB_CLIENT_ID: 'gh-client-123' }),
      orgs,
    );
    const res3 = await oauthConfigured.getInstallFlow(USER_ADMIN_A, { orgId: ORG_A_ID });
    expect(res3.configured).toBe(true);
    expect(res3.mode).toBe('oauth');
    expect(res3.installUrl).toContain('https://github.com/login/oauth/authorize');

    // Cross-tenant access denied
    await expect(
      unconfigured.getInstallFlow(USER_ADMIN_A, { orgId: ORG_B_ID }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('isolates repositories and branch selection per organization and enforces RBAC (T031)', async () => {
    const db = createFakeGithubDb();
    const orgs = new OrganizationsService(db.service);
    const repos = new GithubRepositoriesService(db.service, orgs);

    const alphaList = await repos.listRepositories(USER_ADMIN_A, ORG_A_ID);
    expect(alphaList.repositories.map((r) => r.fullName)).toEqual(['org-alpha/web-app']);

    // Cross-org access denied with 404
    await expect(repos.listRepositories(USER_ADMIN_A, ORG_B_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(repos.listRepositories(USER_ADMIN_A, 'invalid-id')).rejects.toBeInstanceOf(
      BadRequestException,
    );

    // Viewer cannot connect repositories
    await expect(
      repos.connectRepository(USER_VIEWER_A, ORG_A_ID, {
        fullName: 'org-alpha/viewer-blocked',
        defaultBranch: 'main',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Cannot attach another org's installation
    await expect(
      repos.connectRepository(USER_ADMIN_A, ORG_A_ID, {
        fullName: 'org-alpha/hijack-attempt',
        defaultBranch: 'main',
        installationId: db.installations[0].id,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Admin connects new repo and updates selected branches
    const created = await repos.connectRepository(USER_ADMIN_A, ORG_A_ID, {
      fullName: 'org-alpha/api-service',
      defaultBranch: 'main',
      selectedBranches: ['main', 'release'],
    });
    expect(created.syncStatus).toBe('pending');
    expect(created.selectedBranches).toEqual(['main', 'release']);

    const updated = await repos.updateRepository(USER_ADMIN_A, ORG_A_ID, created.id, {
      selectedBranches: ['main', 'staging', 'release'],
    });
    expect(updated.selectedBranches).toEqual(['main', 'staging', 'release']);
  });

  it('verifies HMAC-SHA256 webhook signatures, fails closed, encrypts payloads, and enforces async ack SLA (T033, NFR-003, NFR-005)', async () => {
    const db = createFakeGithubDb();
    const sync = new GithubSyncService();

    // Fails closed when secret is missing
    const noSecretSvc = new GithubWebhookService(
      db.service,
      buildConfig({ GITHUB_WEBHOOK_SECRET: undefined }),
      sync,
    );
    await expect(
      noSecretSvc.handleWebhook(Buffer.from('{}'), {}, {
        eventType: 'ping',
        deliveryId: 'd-0',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    const svc = new GithubWebhookService(db.service, buildConfig(), sync);
    const payload = {
      ref: 'refs/heads/develop',
      after: 'deadbeef1234567890',
      repository: { id: 1001, full_name: 'org-alpha/web-app' },
      pusher: { name: 'alice' },
      head_commit: {
        id: 'deadbeef1234567890',
        message: 'feat: add auth checks',
        author: { name: 'Alice' },
        added: ['src/auth.ts'],
        modified: ['src/app.ts'],
        removed: [],
      },
      commits: [
        {
          id: 'deadbeef1234567890',
          message: 'feat: add auth checks',
          author: { name: 'Alice' },
          timestamp: '2026-12-31T10:00:00Z',
          added: ['src/auth.ts'],
          modified: ['src/app.ts'],
          removed: ['src/legacy.ts'],
        },
      ],
    };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const validSig = computeGithubWebhookSignature(rawBody, WEBHOOK_SECRET);

    expect(verifyGithubWebhookSignature(rawBody, validSig, WEBHOOK_SECRET)).toBe(true);
    expect(verifyGithubWebhookSignature(rawBody, 'sha256=bad', WEBHOOK_SECRET)).toBe(false);

    // Invalid signature rejected with 401
    await expect(
      svc.handleWebhook(rawBody, payload, {
        eventType: 'push',
        deliveryId: 'd-bad-sig',
        signature256: 'sha256=0000',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // Missing headers rejected with 400
    await expect(
      svc.handleWebhook(rawBody, payload, { eventType: 'push', signature256: validSig }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Valid signed push event is processed and recorded
    const first = await svc.handleWebhook(rawBody, payload, {
      eventType: 'push',
      deliveryId: 'delivery-push-1',
      signature256: validSig,
    });
    expect(first.status).toBe('processed');
    expect(first.duplicate).toBe(false);
    expect(first.branch).toBe('develop');
    expect(first.changedFilesCount).toBe(3);
    expect(first.commitsCount).toBe(1);
    expect(first.encryptedAtRest).toBe(true);
    expect(first.ackSlaMs).toBe(5000);
    expect(first.withinSla).toBe(true);
    expect(typeof first.ackLatencyMs).toBe('number');
    const storedEvent = db.events.find((e) => e.delivery_id === 'delivery-push-1');
    expect(storedEvent).toBeDefined();
    expect(storedEvent?.payload).toMatchObject({ encrypted: true, algorithm: 'aes-256-gcm' });
    expect(JSON.stringify(storedEvent?.payload)).not.toContain('feat: add auth checks');

    // Explicit async mode acknowledges immediately with status 'accepted' and runs hooks asynchronously
    const hookFn = vi.fn(async () => ({ pipelineRunId: 'async-run-1', pipelineStatus: 'queued' }));
    svc.registerEventHook(hookFn);
    const asyncPayload = { ...payload, after: 'async1234567890' };
    const asyncRaw = Buffer.from(JSON.stringify(asyncPayload), 'utf8');
    const asyncSig = computeGithubWebhookSignature(asyncRaw, WEBHOOK_SECRET);
    const asyncRes = await svc.handleWebhook(asyncRaw, asyncPayload, {
      eventType: 'push',
      deliveryId: 'delivery-push-async-1',
      signature256: asyncSig,
      asyncMode: 'true',
    });
    expect(asyncRes.status).toBe('accepted');
    expect(asyncRes.processingMode).toBe('async');
    expect(asyncRes.withinSla).toBe(true);
    expect(asyncRes.ackLatencyMs).toBeLessThan(5000);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(hookFn).toHaveBeenCalledTimes(1);

    // Replay of same delivery ID is idempotent
    const second = await svc.handleWebhook(rawBody, payload, {
      eventType: 'push',
      deliveryId: 'delivery-push-1',
      signature256: validSig,
    });
    expect(second.status).toBe('duplicate');
    expect(second.duplicate).toBe(true);
    expect(db.events.filter((e) => e.delivery_id === 'delivery-push-1')).toHaveLength(1);
  });

  it('parses pull_request events and enforces tenant isolation on repository events endpoint (T034, T035)', async () => {
    const parsedPr = parseGithubWebhookPayload('pull_request', {
      action: 'opened',
      repository: { id: 1001, full_name: 'org-alpha/web-app' },
      pull_request: {
        number: 42,
        title: 'Add tenant isolation tests',
        head: { ref: 'feat/isolation', sha: 'cafebabe123456' },
        user: { login: 'alice' },
        changed_files_list: ['apps/api/test/tenant-isolation.spec.ts'],
      },
    });
    expect(parsedPr.eventType).toBe('pull_request');
    expect(parsedPr.prNumber).toBe(42);
    expect(parsedPr.branch).toBe('feat/isolation');
    expect(parsedPr.changedFiles).toEqual(['apps/api/test/tenant-isolation.spec.ts']);

    const db = createFakeGithubDb();
    const orgs = new OrganizationsService(db.service);
    const repos = new GithubRepositoriesService(db.service, orgs);
    const repoAId = db.repositories[0].id;

    // Member of Org A sees Org A's seeded event
    const eventsRes = await repos.listRepositoryEvents(USER_ADMIN_A, repoAId, {
      eventType: 'push',
      branch: 'main',
    });
    expect(eventsRes.repository.fullName).toBe('org-alpha/web-app');
    expect(eventsRes.events).toHaveLength(1);
    expect(eventsRes.events[0].deliveryId).toBe('seed-delivery-1');

    // Member of Org B CANNOT read Org A's repository events
    await expect(repos.listRepositoryEvents(USER_ADMIN_B, repoAId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('normalizes subscription status "canceled" alias to "cancelled" (FR-005)', () => {
    const parsed = updateSubscriptionSchema.parse({ plan: 'startup', status: 'canceled' });
    expect(parsed.status).toBe('cancelled');
    expect(updateSubscriptionSchema.parse({ plan: 'agency', status: 'past_due' }).status).toBe(
      'past_due',
    );
  });

  it('exposes minimum-necessary GitHub permissions manifest (T036)', () => {
    const manifest = getGithubPermissionsManifest();
    expect(manifest.principle).toBe('least_privilege');
    expect(manifest.permissionsMap).toEqual({
      metadata: 'read',
      contents: 'read',
      pull_requests: 'write',
      checks: 'write',
    });
    expect(manifest.excludedPermissions).toContain('contents:write');
    expect(manifest.excludedPermissions).toContain('administration');
    expect(manifest.oauthFallbackScopes).not.toContain('repo');
  });

  it('synchronizes branches/commits (manual & scheduled) and compares refs (Story 2.3)', async () => {
    const db = createFakeGithubDb();
    const orgs = new OrganizationsService(db.service);
    const repos = new GithubRepositoriesService(db.service, orgs);
    const repoAId = db.repositories[0].id;

    // Viewer cannot sync
    await expect(repos.syncRepository(USER_VIEWER_A, repoAId, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const syncResult = await repos.syncRepository(USER_ADMIN_A, repoAId, {
      triggerType: 'scheduled',
      branches: [
        { name: 'main', headSha: 'aaa1111' },
        { name: 'develop', headSha: 'bbb2222' },
      ],
      commits: [
        {
          sha: 'aaa1111',
          branch: 'main',
          message: 'base commit',
          addedFiles: ['src/base.ts'],
        },
        {
          sha: 'bbb2222',
          branch: 'develop',
          message: 'feature commit',
          addedFiles: ['src/feature.ts'],
          modifiedFiles: ['src/base.ts'],
        },
      ],
    });

    expect(syncResult.syncRun.triggerType).toBe('scheduled');
    expect(syncResult.branches.length).toBeGreaterThanOrEqual(2);
    expect(syncResult.commitsSynced).toBeGreaterThanOrEqual(2);

    const comparison = await repos.compareRefs(USER_ADMIN_A, repoAId, {
      base: 'main',
      head: 'develop',
    });
    expect(comparison.aheadCount).toBe(1);
    expect(comparison.addedFiles).toContain('src/feature.ts');
    expect(comparison.modifiedFiles).toContain('src/base.ts');

    // Cross-org denied
    await expect(
      repos.compareRefs(USER_ADMIN_B, repoAId, { base: 'main', head: 'develop' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
