import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { EnvConfig } from '../config';
import { PG_POOL } from './database.constants';
import { DatabaseService } from './database.service';
import { MigrationRunner } from './migration-runner';

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvConfig, true>): Pool => {
        return new Pool({
          connectionString: config.get('DATABASE_URL', { infer: true }),
          max: config.get('DATABASE_POOL_MAX', { infer: true }),
          connectionTimeoutMillis: config.get('DATABASE_CONNECTION_TIMEOUT_MS', { infer: true }),
          idleTimeoutMillis: 30000,
        });
      },
    },
    MigrationRunner,
    DatabaseService,
  ],
  exports: [PG_POOL, MigrationRunner, DatabaseService],
})
export class DatabaseModule {}
