import { timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { EnvConfig } from '../../common/config';

function tokensMatch(expected: string, received: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(received, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

function extractWorkerToken(req: Request): string | null {
  const headerToken = req.header('x-internal-worker-token');
  if (headerToken && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const authHeader = req.header('authorization');
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }
  return null;
}

@Injectable()
export class InternalWorkerAuthGuard implements CanActivate {
  constructor(private readonly config: ConfigService<EnvConfig, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const expectedToken = this.config.get('INTERNAL_WORKER_TOKEN', { infer: true });
    if (!expectedToken) {
      throw new ServiceUnavailableException('Internal worker API token is not configured');
    }

    const req = context.switchToHttp().getRequest<Request>();
    const receivedToken = extractWorkerToken(req);
    if (!receivedToken || !tokensMatch(expectedToken, receivedToken)) {
      throw new UnauthorizedException('Invalid or missing internal worker token');
    }

    return true;
  }
}
