import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { cancelEvent } from '../services/cancellation';
import {
  parseEventInput,
  type EventFormValues,
} from '../domain/eventInput';
import {
  formatMoney,
  formatStartsAtDisplay,
  formatStartsAtInput,
  statusLabel,
} from '../domain/format';
import { withTransaction } from '../db';
import { opaqueId } from '../ids';
import { requireOrganizer } from '../http/guards';
import { redirect, sendErrorPage, sendPage } from '../http/pages';
import {
  EMPTY_PANEL,
  getEventPanel,
} from '../services/dashboard';
import {
  checkInMessage,
  checkInTicket,
} from '../services/checkin';

export interface OrganizerRouteDependencies {
  pool: Pool;
}

interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  status: 'draft' | 'published' | 'cancelled';
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const EVENT_COLUMNS = `
  id, organizer_id, name, starts_at, venue, capacity, price_cents,
  status, cancelled_at, created_at, updated_at
`;

function requestParam(request: FastifyRequest, name: string): string {
  const params = (request.params ?? {}) as Record<string, unknown>;
  const value = params[name];
  return typeof value === 'string' ? value : '';
}

function requestQuery(request: FastifyRequest): Record<string, unknown> {
  if (
    request.query &&
    typeof request.query === 'object' &&
    !Array.isArray(request.query)
  ) {
    return request.query as Record<string, unknown>;
  }
  return {};
}

function requestBody(request: FastifyRequest): Record<string, unknown> {
  if (
    request.body &&
    typeof request.body === 'object' &&
    !Array.isArray(request.body)
  ) {
    return request.body as Record<string, unknown>;
  }
  return {};
}

function valuesFromEvent(event: EventRow): EventFormValues {
  return {
    name: event.name,
    venue: event.venue,
    startsAt: formatStartsAtInput(event.starts_at),
    capacity: String(event.capacity),
    price: (event.price_cents / 100).toFixed(2),
  };
}

function eventPageData(
  event: EventRow,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    title: event.name,
    canCancel: event.status === 'published',
    event,
    formValues: valuesFromEvent(event),
    errors: {},
    notice: null,
    canEdit: event.status !== 'cancelled',
    canPublish: event.status === 'draft',
    panel: EMPTY_PANEL,
    checkInMessage: null,
    checkInCode: '',
    statusLabel,
    formatMoney,
    formatStartsAtDisplay,
    ...overrides,
  };
}

async function findOwnedEvent(
  pool: Pool,
  eventId: string,
  organizerId: string,
): Promise<EventRow | null> {
  const { rows } = await pool.query<EventRow>(
    `SELECT ${EVENT_COLUMNS}
       FROM events
      WHERE id = $1 AND organizer_id = $2`,
    [eventId, organizerId],
  );
  return rows[0] ?? null;
}

async function countOccupiedTickets(
  client: PoolClient,
  eventId: string,
): Promise<number> {
  const { rows } = await client.query<{ occupied: number }>(
    `SELECT count(*)::int AS occupied
       FROM tickets
      WHERE event_id = $1
        AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0]?.occupied ?? 0;
}

type UpdateOutcome =
  | { kind: 'ok' }
  | { kind: 'not_found' }
  | { kind: 'cancelled' }
  | { kind: 'capacity_floor' };

async function updateEventInTransaction(
  pool: Pool,
  eventId: string,
  organizerId: string,
  input: {
    name: string;
    venue: string;
    startsAt: Date;
    capacity: number;
    priceCents: number;
  },
): Promise<UpdateOutcome> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
         FROM events
        WHERE id = $1 AND organizer_id = $2
        FOR UPDATE`,
      [eventId, organizerId],
    );
    const event = rows[0];

    if (!event) {
      return { kind: 'not_found' };
    }
    if (event.status === 'cancelled') {
      return { kind: 'cancelled' };
    }

    const occupied = await countOccupiedTickets(client, eventId);
    if (input.capacity < occupied) {
      return { kind: 'capacity_floor' };
    }

    await client.query(
      `UPDATE events
          SET name = $1,
              venue = $2,
              starts_at = $3,
              capacity = $4,
              price_cents = $5,
              updated_at = now()
        WHERE id = $6`,
      [
        input.name,
        input.venue,
        input.startsAt,
        input.capacity,
        input.priceCents,
        eventId,
      ],
    );

    return { kind: 'ok' };
  });
}

export function registerOrganizerRoutes(
  app: FastifyInstance,
  dependencies: OrganizerRouteDependencies,
): void {
  const { pool } = dependencies;

  app.get('/organizer/events', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const { rows } = await pool.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
         FROM events
        WHERE organizer_id = $1
        ORDER BY starts_at ASC, created_at ASC`,
      [user.id],
    );

    return sendPage(reply, 200, 'events-list', {
      title: 'Meus eventos',
      user,
      events: rows,
      statusLabel,
      formatMoney,
      formatStartsAtDisplay,
    });
  });

  app.get('/organizer/events/new', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    return sendPage(reply, 200, 'event-new', {
      title: 'Novo evento',
      user,
      values: {
        name: '',
        venue: '',
        startsAt: '',
        capacity: '',
        price: '',
      },
      errors: {},
    });
  });

  app.post('/organizer/events', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const parsed = parseEventInput(request.body);
    if (!parsed.ok) {
      return sendPage(reply, 422, 'event-new', {
        title: 'Novo evento',
        user,
        values: parsed.values,
        errors: parsed.errors,
      });
    }

    const eventId = opaqueId('evt');
    await pool.query(
      `INSERT INTO events
         (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')`,
      [
        eventId,
        user.id,
        parsed.value.name,
        parsed.value.startsAt,
        parsed.value.venue,
        parsed.value.capacity,
        parsed.value.priceCents,
      ],
    );

    return redirect(
      reply,
      `/organizer/events/${encodeURIComponent(eventId)}?created=1`,
    );
  });

  app.get('/organizer/events/:id', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const event = await findOwnedEvent(
      pool,
      requestParam(request, 'id'),
      user.id,
    );
    if (!event) {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }

    const query = requestQuery(request);
    const notice =
      query.created === '1'
        ? 'Evento criado como rascunho.'
        : query.updated === '1'
          ? 'Evento atualizado.'
          : null;
    const panel = (await getEventPanel(pool, event.id)) ?? EMPTY_PANEL;

    return sendPage(
      reply,
      200,
      'event-manage',
      eventPageData(event, { user, notice, panel }),
    );
  });

  app.post('/organizer/events/:id/check-in', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const eventId = requestParam(request, 'id');
    const event = await findOwnedEvent(pool, eventId, user.id);
    if (!event) {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }

    const body = requestBody(request);
    const rawCode = typeof body.code === 'string' ? body.code : '';
    const decision = await checkInTicket(pool, event.id, rawCode);

    const updatedEvent =
      (await findOwnedEvent(pool, eventId, user.id)) ?? event;
    const panel =
      (await getEventPanel(pool, updatedEvent.id)) ?? EMPTY_PANEL;

    return sendPage(
      reply,
      200,
      'event-manage',
      eventPageData(updatedEvent, {
        user,
        panel,
        checkInMessage: checkInMessage(decision),
        checkInCode: rawCode.trim().toUpperCase(),
      }),
    );
  });

  app.post('/organizer/events/:id', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const eventId = requestParam(request, 'id');
    const event = await findOwnedEvent(pool, eventId, user.id);
    if (!event) {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }
    if (event.status === 'cancelled') {
      return sendErrorPage(
        reply,
        409,
        'Evento cancelado não pode ser editado',
      );
    }

    const parsed = parseEventInput(request.body);
    if (!parsed.ok) {
      const panel = (await getEventPanel(pool, event.id)) ?? EMPTY_PANEL;
      return sendPage(
        reply,
        422,
        'event-manage',
        eventPageData(event, {
          user,
          formValues: parsed.values,
          errors: parsed.errors,
          panel,
        }),
      );
    }

    const outcome = await updateEventInTransaction(
      pool,
      eventId,
      user.id,
      parsed.value,
    );

    if (outcome.kind === 'not_found') {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }
    if (outcome.kind === 'cancelled') {
      return sendErrorPage(
        reply,
        409,
        'Evento cancelado não pode ser editado',
      );
    }
    if (outcome.kind === 'capacity_floor') {
      const panel = (await getEventPanel(pool, event.id)) ?? EMPTY_PANEL;
      return sendPage(
        reply,
        422,
        'event-manage',
        eventPageData(event, {
          user,
          formValues: parsed.values,
          errors: {
            capacity:
              'Lotação não pode ser menor que as vagas ocupadas',
          },
          panel,
        }),
      );
    }

    return redirect(
      reply,
      `/organizer/events/${encodeURIComponent(eventId)}?updated=1`,
    );
  });

  app.post('/organizer/events/:id/publish', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const eventId = requestParam(request, 'id');
    const { rowCount } = await pool.query(
      `UPDATE events
          SET status = 'published',
              updated_at = now()
        WHERE id = $1
          AND organizer_id = $2
          AND status = 'draft'`,
      [eventId, user.id],
    );

    if (rowCount === 1) {
      return redirect(
        reply,
        `/organizer/events/${encodeURIComponent(eventId)}`,
      );
    }

    const { rows } = await pool.query<{ status: EventRow['status'] }>(
      'SELECT status FROM events WHERE id = $1 AND organizer_id = $2',
      [eventId, user.id],
    );
    if (!rows[0]) {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }

    return sendErrorPage(reply, 409, 'Evento não está em rascunho');
  });

  app.post('/organizer/events/:id/cancel', async (request, reply) => {
    const user = await requireOrganizer(request, reply);
    if (!user) {
      return reply;
    }

    const eventId = requestParam(request, 'id');
    const decision = await cancelEvent(pool, eventId, user.id);

    if (decision === 'not_found') {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }
    if (decision === 'not_published') {
      return sendErrorPage(reply, 409, 'Evento não publicado');
    }

    return redirect(
      reply,
      `/organizer/events/${encodeURIComponent(eventId)}?cancelled=1`,
    );
  });
}
