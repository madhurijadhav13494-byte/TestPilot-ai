import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { EnvConfig, createRateLimitMiddleware } from './common/config';
import { createRequestContextMiddleware, StructuredLoggerService } from './common/logging';
import { MetricsService } from './common/monitoring';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  const logger = app.get(StructuredLoggerService);
  const metrics = app.get(MetricsService);
  const config = app.get(ConfigService<EnvConfig, true>);

  app.useLogger(logger);
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    // NFR-003 / T121: Hardened transport & browser security headers
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });
  app.use(createRequestContextMiddleware(logger, metrics));
  app.use(createRateLimitMiddleware());

  const apiPrefix = config.get('API_PREFIX', { infer: true });
  const corsOrigin = config.get('CORS_ORIGIN', { infer: true });
  const port = config.get('PORT', { infer: true });

  app.setGlobalPrefix(apiPrefix);
  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'X-Trace-Id'],
  });
  app.enableShutdownHooks();

  await app.listen(port, '0.0.0.0');
  logger.info(
    `API server listening on 0.0.0.0:${port}/${apiPrefix}`,
    { port, apiPrefix, env: config.get('NODE_ENV', { infer: true }) },
    'Bootstrap',
  );
}

void bootstrap();
