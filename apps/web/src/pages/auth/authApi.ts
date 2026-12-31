export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  githubConnected: boolean;
  createdAt: string;
}

export interface AuthSessionResponse {
  user: AuthUser;
  session: {
    id: string;
    expiresAt: string;
    createdAt: string;
  };
}

export interface AuthLoginResponse {
  sessionToken: string;
  expiresAt: string;
  user: AuthUser;
}

export interface AuthRegisterResponse {
  userId: string;
  email: string;
  name: string;
  sessionToken: string;
  expiresAt: string;
  user: AuthUser;
}

export class AuthApiError extends Error {
  readonly status: number;
  readonly errors: string[];

  constructor(message: string, status: number, errors: string[] = []) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.errors = errors;
  }
}

async function parseErrorResponse(res: Response, fallback: string): Promise<AuthApiError> {
  try {
    const body = (await res.json()) as {
      message?: string | string[];
      errors?: string[];
    };
    const errors = Array.isArray(body.errors)
      ? body.errors.filter((item): item is string => typeof item === 'string')
      : [];
    const message = Array.isArray(body.message)
      ? body.message[0] ?? fallback
      : typeof body.message === 'string' && body.message.trim().length > 0
        ? body.message
        : errors[0] ?? fallback;
    return new AuthApiError(message, res.status, errors);
  } catch {
    return new AuthApiError(fallback, res.status);
  }
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthLoginResponse> {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to sign in. Please check your credentials.');
  }

  return (await res.json()) as AuthLoginResponse;
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthRegisterResponse> {
  const res = await fetch('/api/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to create your account right now.');
  }

  return (await res.json()) as AuthRegisterResponse;
}

export async function logoutUser(): Promise<void> {
  const res = await fetch('/api/v1/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });

  if (!res.ok && res.status !== 204 && res.status !== 401) {
    throw await parseErrorResponse(res, 'Unable to sign out right now.');
  }
}

export async function getCurrentSession(signal?: AbortSignal): Promise<AuthSessionResponse | null> {
  const res = await fetch('/api/v1/auth/session', {
    credentials: 'include',
    signal,
  });

  if (res.status === 401) {
    return null;
  }

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to verify session status.');
  }

  return (await res.json()) as AuthSessionResponse;
}
