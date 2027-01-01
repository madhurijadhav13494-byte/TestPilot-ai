import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, SessionAuthGuard } from '../auth';
import { SecurityService } from './security.service';
import type {
  SecurityFindingsResponse,
  SecurityReport,
  SecurityScanListResponse,
  SecurityScanResponse,
} from './security.types';

@Controller()
@UseGuards(SessionAuthGuard)
export class SecurityController {
  constructor(private readonly securityService: SecurityService) {}

  @Post('repositories/:repositoryId/security-scans')
  @HttpCode(HttpStatus.CREATED)
  runSecurityScan(
    @Param('repositoryId') repositoryId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<SecurityScanResponse> {
    return this.securityService.runSecurityScan(
      req.authSession!.user.id,
      repositoryId,
      body,
    );
  }

  @Get('repositories/:repositoryId/security-scans')
  listSecurityScans(
    @Param('repositoryId') repositoryId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<SecurityScanListResponse> {
    return this.securityService.listSecurityScans(
      req.authSession!.user.id,
      repositoryId,
    );
  }

  @Get('security-scans/:id')
  getSecurityScan(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<SecurityScanResponse> {
    return this.securityService.getSecurityScan(req.authSession!.user.id, id);
  }

  @Get('security-scans/:id/report')
  getSecurityReport(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<SecurityReport> {
    return this.securityService.getSecurityReport(req.authSession!.user.id, id);
  }

  @Get('security-scans/:id/findings')
  getSecurityFindings(
    @Param('id') id: string,
    @Query('severity') severity: string | undefined,
    @Query('category') category: string | undefined,
    @Query('scanner') scanner: string | undefined,
    @Query('kind') kind: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<SecurityFindingsResponse> {
    return this.securityService.getSecurityFindings(req.authSession!.user.id, id, {
      severity,
      category,
      scanner,
      kind,
    });
  }
}
