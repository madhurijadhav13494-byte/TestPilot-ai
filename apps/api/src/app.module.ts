import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config';
import { DatabaseModule } from './common/database';
import { AppController } from './app.controller';
import { AuthModule } from './auth';

@Module({
  imports: [AppConfigModule, DatabaseModule, AuthModule],
  controllers: [AppController],
})
export class AppModule {}
