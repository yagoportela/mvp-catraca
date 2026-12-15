import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { hashPassword } from './auth/password';

const SEED_LOCK_ID = 918_273_646;
const CANONICAL_PASSWORD = 'catraca123';

interface CanonicalUser {
  id: string;
  name: string;
  email: string;
  role: 'organizer' | 'participant';
}

const CANONICAL_USERS: CanonicalUser[] = [
  {
    id: 'usr_seed_organizer_a',
    name: 'Organizador A',
    email: 'organizador.a@catraca.local',
    role: 'organizer',
  },
  {
    id: 'usr_seed_organizer_b',
    name: 'Organizador B',
    email: 'organizador.b@catraca.local',
    role: 'organizer',
  },
  {
    id: 'usr_seed_participant',
    name: 'Participante Seed',
    email: 'participante@catraca.local',
    role: 'participant',
  },
];

const PARTNER_KEY_ID = 'key_seed';
const PARTNER_KEY_LABEL = 'seed';

export async function seedDatabase(
  pool: Pool,
  partnerApiKey: string = process.env.PARTNER_API_KEY ?? 'catraca-partner-key',
): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [SEED_LOCK_ID]);

    for (const user of CANONICAL_USERS) {
      const passwordHash = await hashPassword(CANONICAL_PASSWORD);
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE lower(email) = lower($1) FOR UPDATE',
        [user.email],
      );

      if (existing.rows[0]) {
        await client.query(
          `UPDATE users
              SET name = $1,
                  email = $2,
                  password_hash = $3,
                  role = $4
            WHERE id = $5`,
          [user.name, user.email, passwordHash, user.role, existing.rows[0].id],
        );
      } else {
        await client.query(
          `INSERT INTO users (id, name, email, password_hash, role)
           VALUES ($1, $2, $3, $4, $5)`,
          [user.id, user.name, user.email, passwordHash, user.role],
        );
      }
    }

    const keyHash = createHash('sha256').update(partnerApiKey).digest('hex');
    const existingKey = await client.query<{ id: string }>(
      'SELECT id FROM partner_api_keys WHERE label = $1 FOR UPDATE',
      [PARTNER_KEY_LABEL],
    );

    if (existingKey.rows[0]) {
      await client.query(
        'UPDATE partner_api_keys SET key_hash = $1 WHERE id = $2',
        [keyHash, existingKey.rows[0].id],
      );
    } else {
      await client.query(
        `INSERT INTO partner_api_keys (id, label, key_hash)
         VALUES ($1, $2, $3)`,
        [PARTNER_KEY_ID, PARTNER_KEY_LABEL, keyHash],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Mantém o erro original.
    }
    throw error;
  } finally {
    client.release();
  }
}
