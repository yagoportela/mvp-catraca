import path from 'node:path';
import { loadConfig } from '../config';
import { createPool } from '../db';
import { runMigrations } from '../migrations';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  try {
    const result = await runMigrations(
      pool,
      path.join(process.cwd(), 'migrations'),
    );
    if (result.applied.length === 0) {
      console.log('Nenhuma migration pendente.');
    } else {
      console.log(`Migrations aplicadas: ${result.applied.join(', ')}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Falha ao aplicar migrations:', error);
  process.exitCode = 1;
});
