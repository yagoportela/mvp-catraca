import type { Pool } from 'pg';
import { withTransaction } from '../db';

export type CancellationDecision =
  | 'cancelled'
  | 'already_cancelled'
  | 'not_published'
  | 'not_found';

export function decideCancellation(status: string | null): CancellationDecision {
  if (status === null) {
    return 'not_found';
  }
  if (status === 'cancelled') {
    return 'already_cancelled';
  }
  if (status === 'published') {
    return 'cancelled';
  }
  return 'not_published';
}

export async function cancelEvent(
  pool: Pool,
  eventId: string,
  organizerId: string,
): Promise<CancellationDecision> {
  return withTransaction(pool, async (client) => {
    const eventResult = await client.query<{ id: string; status: string }>(
      `SELECT id, status
         FROM events
        WHERE id = $1 AND organizer_id = $2
        FOR UPDATE`,
      [eventId, organizerId],
    );
    const event = eventResult.rows[0];
    const decision = decideCancellation(event?.status ?? null);

    if (decision !== 'cancelled') {
      return decision;
    }

    const updateEvent = await client.query(
      `UPDATE events
          SET status = 'cancelled',
              cancelled_at = now()
        WHERE id = $1
          AND organizer_id = $2
          AND status = 'published'`,
      [eventId, organizerId],
    );

    if ((updateEvent.rowCount ?? 0) !== 1) {
      throw new Error('Cancelamento não aplicado pelo update condicional.');
    }

    await client.query(
      `UPDATE tickets
          SET status = CASE
            WHEN status = 'confirmed' THEN 'refunded'
            WHEN status = 'pending'   THEN 'cancelled'
          END
        WHERE event_id = $1
          AND status IN ('pending', 'confirmed')`,
      [eventId],
    );

    return 'cancelled';
  });
}
