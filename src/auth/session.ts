import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';

export const SESSION_COOKIE = 'catraca_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'organizer' | 'participant';
}

interface SessionUserRow extends SessionUser {
  expires_at: Date;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(
  pool: Pool,
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [tokenHash, userId, expiresAt],
  );

  return { token, expiresAt };
}

export async function loadSessionUser(
  pool: Pool,
  token: string,
): Promise<SessionUser | null> {
  const tokenHash = hashSessionToken(token);
  const { rows } = await pool.query<SessionUserRow>(
    `SELECT u.id, u.name, u.email, u.role, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1`,
    [tokenHash],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  if (row.expires_at.getTime() <= Date.now()) {
    await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
  };
}

export async function deleteSession(pool: Pool, token: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [
    hashSessionToken(token),
  ]);
}
