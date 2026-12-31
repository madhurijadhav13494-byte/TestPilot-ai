import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from './auth.constants';
import { AuthService } from './auth.service';
import type { AuthenticatedSession, LoginResponse, RegisterResponse } from './auth.types';
import { extractSessionToken } from './session-auth.guard';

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

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setSessionCookie(req: Request, res: Response, token: string): void {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      path: '/',
      maxAge: SESSION_TTL_MS,
    });
  }

  private clearSessionCookie(req: Request, res: Response): void {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      path: '/',
    });
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RegisterResponse> {
    const result = await this.authService.register(body);
    this.setSessionCookie(req, res, result.sessionToken);
    return result;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.authService.login(body);
    this.setSessionCookie(req, res, result.sessionToken);
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token = extractSessionToken(req);
    try {
      await this.authService.logout(token);
    } finally {
      this.clearSessionCookie(req, res);
    }
  }

  @Get('session')
  async getSession(@Req() req: Request): Promise<AuthenticatedSession> {
    const token = extractSessionToken(req);
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }
    const session = await this.authService.getSessionByToken(token);
    if (!session) {
      throw new UnauthorizedException('Invalid or expired session');
    }
    return session;
  }

  @Get('me')
  async getMe(@Req() req: Request): Promise<AuthenticatedSession> {
    return this.getSession(req);
  }
}
