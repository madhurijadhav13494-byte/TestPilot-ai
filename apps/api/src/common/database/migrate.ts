import { Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { validateEnv } from '../config';
import { MigrationRunner } from './migration-runner';

async function main(): Promise<void> {
  const logger = new Logger('DatabaseMigrate');
  const env = validateEnv(process.env);
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
  });

  try {
    const runner = new MigrationRunner(pool, undefined, {
      migrationsDir: env.DATABASE_MIGRATIONS_DIR,
    });
    const result = await runner.runPending();
    logger.log(
      `Migrations complete: ${result.applied.length} applied, ${result.skipped.length} skipped, ${result.totalApplied} total (table=${result.table}, dir=${result.directory})`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  const logger = new Logger('DatabaseMigrate');
  const message = err instanceof Error ? err.message : String(err);
  logger.error(`Migration failed: ${message}`);
  process.exit(1);
});
