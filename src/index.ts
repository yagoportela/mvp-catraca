import path from 'node:path';
import { loadConfig } from './config';
import { createPool } from './db';
import { runMigrations } from './migrations';
import { seedDatabase } from './seed';
import { buildServer } from './app';

const MIGRATION_RETRIES = 30;

async function waitForDatabase(
  pool: ReturnType<typeof createPool>,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MIGRATION_RETRIES; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Banco de dados indisponível.');
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.appTimezone) {
    process.env.TZ = config.appTimezone;
  }

  const pool = createPool(config.databaseUrl);
  await waitForDatabase(pool);

  const migrationsDir = path.join(process.cwd(), 'migrations');
  const migrationResult = await runMigrations(pool, migrationsDir);
  if (migrationResult.applied.length > 0) {
    console.log(`Migrations aplicadas: ${migrationResult.applied.join(', ')}`);
  }

  await seedDatabase(pool, config.partnerApiKey);

  const app = await buildServer({ pool, config, logger: true });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Encerrando Catraca');
    await app.close();
    await pool.end();
    process.exit(0);
  };

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });

  await app.listen({ host: '0.0.0.0', port: config.port });
  app.log.info(
    `Catraca pronta em http://localhost:${config.port} (gateway simulado, escala ${config.gatewayDelayScale})`,
  );
}

main().catch((error: unknown) => {
  console.error('Falha ao iniciar a Catraca:', error);
  process.exitCode = 1;
});
