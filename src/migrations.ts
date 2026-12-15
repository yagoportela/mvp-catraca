import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';

const MIGRATION_LOCK_ID = 918_273_645;

interface MigrationFile {
  version: string;
  sql: string;
  checksum: string;
}

interface AppliedMigration {
  version: string;
  checksum: string;
}

export interface MigrationResult {
  applied: string[];
}

export async function loadMigrationFiles(
  migrationsDir: string,
): Promise<MigrationFile[]> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const versions = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));

  return Promise.all(
    versions.map(async (version) => {
      const sql = await readFile(path.join(migrationsDir, version), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      return { version, sql, checksum };
    }),
  );
}

export async function expectedMigrationVersions(
  migrationsDir: string,
): Promise<string[]> {
  const migrations = await loadMigrationFiles(migrationsDir);
  return migrations.map((migration) => migration.version);
}

export async function runMigrations(
  pool: Pool,
  migrationsDir: string,
): Promise<MigrationResult> {
  const migrations = await loadMigrationFiles(migrationsDir);
  const client = await pool.connect();
  const appliedNow: string[] = [];

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query<AppliedMigration>(
      'SELECT version, checksum FROM schema_migrations ORDER BY version',
    );
    const appliedByVersion = new Map(
      rows.map((row) => [row.version, row.checksum]),
    );

    for (const migration of migrations) {
      const previousChecksum = appliedByVersion.get(migration.version);

      if (previousChecksum !== undefined) {
        if (previousChecksum !== migration.checksum) {
          throw new Error(
            `Migration ${migration.version} foi alterada depois de aplicada (checksum divergente).`,
          );
        }
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
          [migration.version, migration.checksum],
        );
        await client.query('COMMIT');
        appliedNow.push(migration.version);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    return { applied: appliedNow };
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]);
    } catch {
      // A conexão será devolvida ao pool; o lock é liberado com ela se falhar.
    }
    client.release();
  }
}
