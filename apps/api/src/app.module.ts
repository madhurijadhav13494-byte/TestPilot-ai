import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config';
import { DatabaseModule } from './common/database';
import { RbacModule } from './common/rbac';
import { AppController } from './app.controller';
import { AuthModule } from './auth';

@Module({
  imports: [AppConfigModule, DatabaseModule, AuthModule, RbacModule],
  controllers: [AppController],
})
export class AppModule {}
