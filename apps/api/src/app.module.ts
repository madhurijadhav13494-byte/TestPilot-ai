import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config';
import { AppController } from './app.controller';

@Module({
  imports: [AppConfigModule],
  controllers: [AppController],
})
export class AppModule {}
