import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config';
import { DatabaseModule } from './common/database';
import { AppController } from './app.controller';

@Module({
  imports: [AppConfigModule, DatabaseModule],
  controllers: [AppController],
})
export class AppModule {}
