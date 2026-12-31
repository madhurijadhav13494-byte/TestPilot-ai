import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvConfig } from './common/config';

@Controller('health')
export class AppController {
  constructor(private readonly config: ConfigService<EnvConfig, true>) {}

  @Get()
  getHealth() {
    return {
      status: 'ok',
      service: 'api',
      env: this.config.get('NODE_ENV', { infer: true }),
      timestamp: new Date().toISOString(),
    };
  }
}
