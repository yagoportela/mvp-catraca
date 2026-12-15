import type { Database } from './availability';

export interface EventPanel {
  confirmed: number;
  pending: number;
  checkins: number;
  available: number;
  revenueCents: number;
  refunded: number;
}

export interface PanelCounts {
  confirmed: number;
  pending: number;
  checkins: number;
  refunded: number;
  revenueCents: number;
}

export const EMPTY_PANEL: EventPanel = {
  confirmed: 0,
  pending: 0,
  checkins: 0,
  available: 0,
  revenueCents: 0,
  refunded: 0,
};

export function derivePanel(
  status: string,
  capacity: number,
  counts: PanelCounts,
): EventPanel {
  if (status === 'cancelled') {
    return {
      confirmed: 0,
      pending: 0,
      checkins: 0,
      available: 0,
      revenueCents: 0,
      refunded: counts.refunded,
    };
  }

  return {
    confirmed: counts.confirmed,
    pending: counts.pending,
    checkins: counts.checkins,
    available: Math.max(capacity - counts.pending - counts.confirmed, 0),
    revenueCents: counts.revenueCents,
    refunded: counts.refunded,
  };
}

interface PanelRow {
  status: string;
  capacity: number;
  confirmed: number;
  pending: number;
  checkins: number;
  refunded: number;
  revenue_cents: string | number;
}

export async function getEventPanel(
  db: Database,
  eventId: string,
): Promise<EventPanel | null> {
  const { rows } = await db.query<PanelRow>(
    `SELECT e.status,
            e.capacity,
            count(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
            count(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
            count(t.id) FILTER (
              WHERE t.status = 'confirmed' AND t.checked_in_at IS NOT NULL
            )::int AS checkins,
            count(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded,
            coalesce(
              sum(t.price_paid_cents) FILTER (WHERE t.status = 'confirmed'),
              0
            )::bigint AS revenue_cents
       FROM events e
       LEFT JOIN tickets t ON t.event_id = e.id
      WHERE e.id = $1
      GROUP BY e.id, e.status, e.capacity`,
    [eventId],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return derivePanel(row.status, row.capacity, {
    confirmed: row.confirmed,
    pending: row.pending,
    checkins: row.checkins,
    refunded: row.refunded,
    revenueCents: Number(row.revenue_cents),
  });
}
