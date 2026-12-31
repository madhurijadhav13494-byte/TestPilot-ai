export { AuthModule } from './auth.module';
export { AuthService } from './auth.service';
export { AuthController } from './auth.controller';
export { GithubAuthController, GithubAuthService, GITHUB_OAUTH_CLIENT } from './github';
export type {
  GithubOAuthClient,
  GithubProfile,
  GithubStatusResponse,
  GithubDisconnectResponse,
} from './github';
export { SessionAuthGuard, extractSessionToken, parseCookies } from './session-auth.guard';
export { generateSessionToken, hashSessionToken } from './password.util';
export type { AuthenticatedRequest } from './session-auth.guard';
export { SESSION_COOKIE_NAME, SESSION_TTL_MS } from './auth.constants';
export type {
  AuthenticatedSession,
  LoginResponse,
  PublicUser,
  RegisterResponse,
  SessionInfo,
} from './auth.types';
