import type { Database } from './availability';

export interface TicketRecord {
  id: string;
  code: string;
  event_id: string;
  status: string;
  checked_in_at: Date | null;
}

export async function findTicketById(
  db: Database,
  ticketId: string,
): Promise<TicketRecord | null> {
  const { rows } = await db.query<TicketRecord>(
    `SELECT id, code, event_id, status, checked_in_at
       FROM tickets
      WHERE id = $1`,
    [ticketId],
  );
  return rows[0] ?? null;
}
