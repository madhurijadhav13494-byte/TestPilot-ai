import { ConfigService } from '@nestjs/config';
import { AppController } from './app.controller';
import { EnvConfig } from './common/config';

describe('AppController', () => {
  it('returns healthy status payload with environment', () => {
    const configService = new ConfigService<EnvConfig, true>({ NODE_ENV: 'test' } as EnvConfig);
    const controller = new AppController(configService);

    const result = controller.getHealth();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('api');
    expect(result.env).toBe('test');
    expect(typeof result.timestamp).toBe('string');
  });
});
