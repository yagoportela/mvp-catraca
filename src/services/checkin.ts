import type { Pool } from 'pg';
import { withTransaction } from '../db';

export type CheckInDecision =
  | 'invalid'
  | 'cancelled'
  | 'not_confirmed'
  | 'already_used'
  | 'released';

export const CHECK_IN_MESSAGES: Record<CheckInDecision, string> = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  not_confirmed: 'Ingresso não confirmado',
  already_used: 'Ingresso já utilizado',
  released: 'Entrada liberada',
};

export interface CheckInState {
  ticketFound: boolean;
  eventStatus?: string | undefined;
  ticketStatus?: string | undefined;
  checkedIn?: boolean | undefined;
}

export function decideCheckIn(state: CheckInState): CheckInDecision {
  if (!state.ticketFound) {
    return 'invalid';
  }
  if (state.eventStatus === 'cancelled') {
    return 'cancelled';
  }
  if (state.ticketStatus !== 'confirmed') {
    return 'not_confirmed';
  }
  if (state.checkedIn) {
    return 'already_used';
  }
  return 'released';
}

export function checkInMessage(decision: CheckInDecision): string {
  return CHECK_IN_MESSAGES[decision];
}

interface TicketCheckRow {
  id: string;
  status: string;
  checked_in_at: Date | null;
}

export async function checkInTicket(
  pool: Pool,
  eventId: string,
  rawCode: string,
): Promise<CheckInDecision> {
  const code = rawCode.trim().toUpperCase();

  return withTransaction(pool, async (client) => {
    const ticketResult = await client.query<TicketCheckRow>(
      `SELECT id, status, checked_in_at
         FROM tickets
        WHERE event_id = $1 AND code = $2`,
      [eventId, code],
    );
    const ticket = ticketResult.rows[0];

    if (!ticket) {
      return 'invalid';
    }

    const eventResult = await client.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1 FOR SHARE',
      [eventId],
    );
    const event = eventResult.rows[0];
    if (!event) {
      throw new Error('Evento não encontrado durante o check-in.');
    }

    const initialDecision = decideCheckIn({
      ticketFound: true,
      eventStatus: event.status,
      ticketStatus: ticket.status,
      checkedIn: ticket.checked_in_at !== null,
    });

    if (initialDecision !== 'released') {
      return initialDecision;
    }

    const update = await client.query(
      `UPDATE tickets
          SET checked_in_at = now()
        WHERE id = $1
          AND status = 'confirmed'
          AND checked_in_at IS NULL`,
      [ticket.id],
    );

    if ((update.rowCount ?? 0) === 1) {
      return 'released';
    }

    const latestResult = await client.query<{
      status: string;
      checked_in_at: Date | null;
    }>(
      'SELECT status, checked_in_at FROM tickets WHERE id = $1',
      [ticket.id],
    );
    const latest = latestResult.rows[0];
    if (!latest) {
      return 'invalid';
    }

    const latestDecision = decideCheckIn({
      ticketFound: true,
      eventStatus: event.status,
      ticketStatus: latest.status,
      checkedIn: latest.checked_in_at !== null,
    });

    if (latestDecision === 'released') {
      throw new Error('Check-in não foi aplicado pelo update condicional.');
    }

    return latestDecision;
  });
}
