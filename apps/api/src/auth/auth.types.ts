export interface PublicUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  githubConnected: boolean;
  createdAt: string;
}

export interface SessionInfo {
  id: string;
  expiresAt: string;
  createdAt: string;
}

export interface AuthenticatedSession {
  user: PublicUser;
  session: SessionInfo;
}

export interface RegisterResponse {
  userId: string;
  email: string;
  name: string;
  sessionToken: string;
  expiresAt: string;
  user: PublicUser;
}

export interface LoginResponse {
  sessionToken: string;
  expiresAt: string;
  user: PublicUser;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string | null;
  name: string;
  github_id: string | null;
  avatar_url: string | null;
  created_at: Date | string;
}

export interface SessionUserRow extends UserRow {
  session_id: string;
  session_expires_at: Date | string;
  session_created_at: Date | string;
  session_revoked_at: Date | string | null;
}
