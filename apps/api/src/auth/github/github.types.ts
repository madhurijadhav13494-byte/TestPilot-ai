import type { PublicUser } from '../auth.types';

export const OAUTH_STATE_COOKIE_NAME = 'tp_oauth_state';
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const GITHUB_OAUTH_CLIENT = Symbol('GITHUB_OAUTH_CLIENT');

export type GithubOAuthMode = 'login' | 'link';

export interface GithubOAuthStatePayload {
  nonce: string;
  mode: GithubOAuthMode;
  userId?: string;
  redirectTo: string;
  exp: number;
}

export interface GithubProfile {
  githubId: string;
  login: string;
  name: string;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
}

export interface GithubOAuthClient {
  exchangeCodeForToken(code: string, redirectUri: string): Promise<string>;
  fetchUserProfile(accessToken: string): Promise<GithubProfile>;
}

export interface GithubStatusResponse {
  configured: boolean;
  connected: boolean;
  githubId: string | null;
  avatarUrl: string | null;
  authorizePath: string;
}

export interface GithubCallbackResult {
  sessionToken: string;
  expiresAt: string;
  user: PublicUser;
  mode: GithubOAuthMode;
  linkedExistingAccount: boolean;
  redirectTo: string;
}

export interface GithubDisconnectResponse {
  disconnected: true;
  user: PublicUser;
}
