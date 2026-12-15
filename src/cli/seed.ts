import { loadConfig } from '../config';
import { createPool } from '../db';
import { seedDatabase } from '../seed';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  try {
    await seedDatabase(pool, config.partnerApiKey);
    console.log('Seed aplicada (idempotente).');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Falha ao executar a seed:', error);
  process.exitCode = 1;
});
