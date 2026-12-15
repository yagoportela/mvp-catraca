import type { Pool, PoolClient } from 'pg';

export type Database = Pool | PoolClient;
export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface PublicEvent {
  id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  occupied: number;
  availableSeats: number;
}

export interface EventAvailability {
  eventId: string;
  status: EventStatus;
  capacity: number;
  occupied: number;
  availableSeats: number;
}

interface OccupiedRow {
  occupied: number;
}

interface PublicEventRow {
  id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  occupied: number;
}

export function availableSeatsFor(
  status: EventStatus,
  capacity: number,
  occupied: number,
): number {
  if (status === 'cancelled') {
    return 0;
  }
  return Math.max(capacity - occupied, 0);
}

export async function countOccupiedSeats(
  db: Database,
  eventId: string,
): Promise<number> {
  const { rows } = await db.query<OccupiedRow>(
    `SELECT count(*)::int AS occupied
       FROM tickets
      WHERE event_id = $1
        AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0]?.occupied ?? 0;
}

export async function getAvailability(
  db: Database,
  eventId: string,
): Promise<EventAvailability | null> {
  const { rows } = await db.query<{
    id: string;
    status: EventStatus;
    capacity: number;
    occupied: number;
  }>(
    `SELECT e.id, e.status, e.capacity, count(t.id)::int AS occupied
       FROM events e
       LEFT JOIN tickets t
         ON t.event_id = e.id
        AND t.status IN ('pending', 'confirmed')
      WHERE e.id = $1
      GROUP BY e.id, e.status, e.capacity`,
    [eventId],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    eventId: row.id,
    status: row.status,
    capacity: row.capacity,
    occupied: row.occupied,
    availableSeats: availableSeatsFor(row.status, row.capacity, row.occupied),
  };
}

function toPublicEvent(row: PublicEventRow): PublicEvent {
  return {
    ...row,
    availableSeats: availableSeatsFor('published', row.capacity, row.occupied),
  };
}

export async function listPublishedEvents(
  db: Database,
): Promise<PublicEvent[]> {
  const { rows } = await db.query<PublicEventRow>(
    `SELECT e.id, e.name, e.starts_at, e.venue, e.capacity, e.price_cents,
            count(t.id)::int AS occupied
       FROM events e
       LEFT JOIN tickets t
         ON t.event_id = e.id
        AND t.status IN ('pending', 'confirmed')
      WHERE e.status = 'published'
      GROUP BY e.id
      ORDER BY e.starts_at ASC, e.created_at ASC`,
  );

  return rows.map(toPublicEvent);
}

export async function getPublishedEvent(
  db: Database,
  eventId: string,
): Promise<PublicEvent | null> {
  const { rows } = await db.query<PublicEventRow>(
    `SELECT e.id, e.name, e.starts_at, e.venue, e.capacity, e.price_cents,
            count(t.id)::int AS occupied
       FROM events e
       LEFT JOIN tickets t
         ON t.event_id = e.id
        AND t.status IN ('pending', 'confirmed')
      WHERE e.id = $1
        AND e.status = 'published'
      GROUP BY e.id`,
    [eventId],
  );

  const row = rows[0];
  return row ? toPublicEvent(row) : null;
}
