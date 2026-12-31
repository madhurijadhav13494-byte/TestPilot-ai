import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../auth.constants';
import { AuthService } from '../auth.service';
import {
  type AuthenticatedRequest,
  extractSessionToken,
  parseCookies,
  SessionAuthGuard,
} from '../session-auth.guard';
import { GithubAuthService } from './github.service';
import {
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_TTL_MS,
  type GithubDisconnectResponse,
  type GithubStatusResponse,
} from './github.types';

function isSecureRequest(req: Request): boolean {
  if (req.secure) {
    return true;
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

function buildCallbackUrl(req: Request): string {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string'
      ? forwardedProto.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.get('host') || '127.0.0.1:3000';
  return `${proto}://${host}/api/v1/auth/github/callback`;
}

@Controller('auth/github')
export class GithubAuthController {
  constructor(
    private readonly githubAuthService: GithubAuthService,
    private readonly authService: AuthService,
  ) {}

  @Get('status')
  async getStatus(@Req() req: Request): Promise<GithubStatusResponse> {
    const token = extractSessionToken(req);
    let userId: string | undefined;
    if (token) {
      const session = await this.authService.getSessionByToken(token);
      userId = session?.user.id;
    }
    return this.githubAuthService.getStatus(userId);
  }

  @Get()
  async authorize(
    @Query('redirect') redirect: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const token = extractSessionToken(req);
    let userId: string | undefined;
    if (token) {
      const session = await this.authService.getSessionByToken(token);
      userId = session?.user.id;
    }

    const { url, state } = this.githubAuthService.buildAuthorizationRedirect({
      userId,
      redirectTo: redirect,
      callbackUrl: buildCallbackUrl(req),
    });

    res.cookie(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      path: '/',
      maxAge: OAUTH_STATE_TTL_MS,
    });

    res.redirect(HttpStatus.FOUND, url);
  }

  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const cookies = parseCookies(req.headers.cookie);
    const cookieState = cookies[OAUTH_STATE_COOKIE_NAME];

    res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      path: '/',
    });

    if (oauthError) {
      const target = `/login?oauth_error=${encodeURIComponent(oauthError)}`;
      res.redirect(HttpStatus.FOUND, target);
      return;
    }

    const result = await this.githubAuthService.handleCallback({
      code,
      state,
      cookieState,
      callbackUrl: buildCallbackUrl(req),
    });

    res.cookie(SESSION_COOKIE_NAME, result.sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      path: '/',
      maxAge: SESSION_TTL_MS,
    });

    const separator = result.redirectTo.includes('?') ? '&' : '?';
    const target = `${result.redirectTo}${separator}github=connected`;
    res.redirect(HttpStatus.FOUND, target);
  }

  @Delete()
  @UseGuards(SessionAuthGuard)
  @HttpCode(HttpStatus.OK)
  async disconnect(@Req() req: AuthenticatedRequest): Promise<GithubDisconnectResponse> {
    return this.githubAuthService.disconnect(req.authSession!.user.id);
  }
}
