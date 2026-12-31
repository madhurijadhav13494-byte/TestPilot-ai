import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GithubAuthController, GithubAuthService } from './github';
import { SessionAuthGuard } from './session-auth.guard';

@Module({
  controllers: [AuthController, GithubAuthController],
  providers: [AuthService, GithubAuthService, SessionAuthGuard],
  exports: [AuthService, GithubAuthService, SessionAuthGuard],
})
export class AuthModule {}
