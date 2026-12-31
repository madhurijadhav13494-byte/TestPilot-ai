export type OrganizationRole = 'admin' | 'developer' | 'qa_engineer' | 'viewer';
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';
export type SubscriptionPlan = 'free' | 'startup' | 'agency' | 'enterprise';
export type SubscriptionStatus = 'active' | 'past_due' | 'cancelled';

export const ROLE_LABELS: Record<OrganizationRole, string> = {
  admin: 'Admin',
  developer: 'Developer',
  qa_engineer: 'QA Engineer',
  viewer: 'Viewer',
};

export interface OrganizationSummary {
  orgId: string;
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
  plan: SubscriptionPlan;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMemberSummary {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: OrganizationRole;
  avatarUrl: string | null;
  githubConnected: boolean;
  joinedAt: string;
}

export interface InvitationSummary {
  invitationId: string;
  id: string;
  organizationId: string;
  organizationName?: string;
  organizationSlug?: string;
  email: string;
  role: OrganizationRole;
  status: InvitationStatus;
  invitedBy: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvitationResponse extends InvitationSummary {
  token: string;
}

export interface AcceptInvitationResponse {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: OrganizationRole;
  status: 'accepted';
}

export interface PlanCatalogEntry {
  id: SubscriptionPlan;
  name: string;
  description: string;
  monthlyPriceUsd: number | null;
  includedSeats: number | null;
  includedMinutes: number | null;
}

export interface SubscriptionResponse {
  organizationId: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  billingDetails: Record<string, unknown>;
  availablePlans: PlanCatalogEntry[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface GithubStatusResponse {
  configured: boolean;
  connected: boolean;
  githubId: string | null;
  avatarUrl: string | null;
  authorizePath: string;
}

export interface OrganizationGithubSettingsResponse {
  organizationId: string;
  prStatusChecksEnabled: boolean;
  prCommentsEnabled: boolean;
  checkName: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export class OrgsApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'OrgsApiError';
    this.status = status;
  }
}

async function parseError(res: Response, fallback: string): Promise<OrgsApiError> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const message = Array.isArray(body.message)
      ? (body.message[0] ?? fallback)
      : typeof body.message === 'string' && body.message.trim().length > 0
        ? body.message
        : fallback;
    return new OrgsApiError(message, res.status);
  } catch {
    return new OrgsApiError(fallback, res.status);
  }
}

export async function listOrganizations(signal?: AbortSignal): Promise<OrganizationSummary[]> {
  const res = await fetch('/api/v1/orgs', { credentials: 'include', signal });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load organizations.');
  }
  const data = (await res.json()) as { organizations: OrganizationSummary[] };
  return Array.isArray(data.organizations) ? data.organizations : [];
}

export async function createOrganization(input: {
  name: string;
  slug?: string;
}): Promise<OrganizationSummary> {
  const res = await fetch('/api/v1/orgs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to create organization.');
  }
  return (await res.json()) as OrganizationSummary;
}

export async function getOrganization(
  orgId: string,
  signal?: AbortSignal,
): Promise<OrganizationSummary> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load organization details.');
  }
  return (await res.json()) as OrganizationSummary;
}

export async function listMembers(
  orgId: string,
  signal?: AbortSignal,
): Promise<OrganizationMemberSummary[]> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/members`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load organization members.');
  }
  const data = (await res.json()) as { members: OrganizationMemberSummary[] };
  return Array.isArray(data.members) ? data.members : [];
}

export async function updateMemberRole(
  orgId: string,
  userId: string,
  role: OrganizationRole,
): Promise<{ orgId: string; userId: string; role: OrganizationRole }> {
  const res = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ role }),
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to update member role.');
  }
  return (await res.json()) as { orgId: string; userId: string; role: OrganizationRole };
}

export async function removeMember(orgId: string, userId: string): Promise<void> {
  const res = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  if (!res.ok && res.status !== 204) {
    throw await parseError(res, 'Unable to remove member.');
  }
}

export async function listOrgInvitations(
  orgId: string,
  signal?: AbortSignal,
): Promise<InvitationSummary[]> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/invitations`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load invitations.');
  }
  const data = (await res.json()) as { invitations: InvitationSummary[] };
  return Array.isArray(data.invitations) ? data.invitations : [];
}

export async function createInvitation(
  orgId: string,
  input: { email: string; role: OrganizationRole },
): Promise<CreateInvitationResponse> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/invitations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to send invitation.');
  }
  return (await res.json()) as CreateInvitationResponse;
}

export async function revokeInvitation(
  orgId: string,
  invitationId: string,
): Promise<InvitationSummary> {
  const res = await fetch(
    `/api/v1/orgs/${encodeURIComponent(orgId)}/invitations/${encodeURIComponent(invitationId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  if (!res.ok) {
    throw await parseError(res, 'Unable to revoke invitation.');
  }
  return (await res.json()) as InvitationSummary;
}

export async function listMyInvitations(signal?: AbortSignal): Promise<InvitationSummary[]> {
  const res = await fetch('/api/v1/invitations/mine', { credentials: 'include', signal });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load pending invitations.');
  }
  const data = (await res.json()) as { invitations: InvitationSummary[] };
  return Array.isArray(data.invitations) ? data.invitations : [];
}

export async function acceptInvitationByToken(token: string): Promise<AcceptInvitationResponse> {
  const res = await fetch('/api/v1/invitations/accept', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ token }),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to accept invitation.');
  }
  return (await res.json()) as AcceptInvitationResponse;
}

export async function acceptInvitationById(
  invitationId: string,
): Promise<AcceptInvitationResponse> {
  const res = await fetch(`/api/v1/invitations/${encodeURIComponent(invitationId)}/accept`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to accept invitation.');
  }
  return (await res.json()) as AcceptInvitationResponse;
}

export async function getSubscription(
  orgId: string,
  signal?: AbortSignal,
): Promise<SubscriptionResponse> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/subscription`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load subscription.');
  }
  return (await res.json()) as SubscriptionResponse;
}

export async function updateSubscription(
  orgId: string,
  input: { plan: SubscriptionPlan; status?: SubscriptionStatus | 'canceled'; billingEmail?: string },
): Promise<SubscriptionResponse> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/subscription`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to update subscription plan.');
  }
  return (await res.json()) as SubscriptionResponse;
}

export async function getGithubStatus(signal?: AbortSignal): Promise<GithubStatusResponse> {
  const res = await fetch('/api/v1/auth/github/status', { credentials: 'include', signal });
  if (!res.ok) {
    throw await parseError(res, 'Unable to check GitHub connection status.');
  }
  return (await res.json()) as GithubStatusResponse;
}

export async function disconnectGithubAccount(): Promise<void> {
  const res = await fetch('/api/v1/auth/github', {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to disconnect GitHub account.');
  }
}

export async function getOrgGithubSettings(
  orgId: string,
  signal?: AbortSignal,
): Promise<OrganizationGithubSettingsResponse> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/github/settings`, {
    credentials: 'include',
    signal,
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to load GitHub PR check settings.');
  }
  return (await res.json()) as OrganizationGithubSettingsResponse;
}

export async function updateOrgGithubSettings(
  orgId: string,
  input: {
    prStatusChecksEnabled?: boolean;
    prCommentsEnabled?: boolean;
    checkName?: string;
  },
): Promise<OrganizationGithubSettingsResponse> {
  const res = await fetch(`/api/v1/orgs/${encodeURIComponent(orgId)}/github/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw await parseError(res, 'Unable to update GitHub PR check settings.');
  }
  return (await res.json()) as OrganizationGithubSettingsResponse;
}
