import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { isValidCardNumber } from '../domain/card';
import {
  formatMoney,
  formatStartsAtDisplay,
  ticketStatusLabel,
} from '../domain/format';
import { requireParticipant } from '../http/guards';
import { redirect, sendErrorPage, sendPage } from '../http/pages';
import {
  getPublishedEvent,
  listPublishedEvents,
  type PublicEvent,
} from '../services/availability';
import {
  PurchaseError,
  type PurchaseService,
} from '../services/purchase';
import type { SessionUser } from '../auth/session';

export interface StoreRouteDependencies {
  pool: Pool;
  purchaseService: PurchaseService;
}

interface TicketRow {
  id: string;
  event_id: string;
  code: string;
  status: string;
  price_paid_cents: number;
  created_at: Date;
  event_name: string;
  starts_at: Date;
}

function requestParam(request: FastifyRequest, name: string): string {
  const params = (request.params ?? {}) as Record<string, unknown>;
  const value = params[name];
  return typeof value === 'string' ? value : '';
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

function eventDetailData(
  event: PublicEvent,
  user: SessionUser | null,
  error: string | null = null,
): Record<string, unknown> {
  const isParticipant = user?.role === 'participant';
  const isOrganizer = user?.role === 'organizer';
  const loginUrl = `/auth/login?next=${encodeURIComponent(
    `/events/${event.id}`,
  )}`;

  return {
    title: event.name,
    user,
    event,
    error,
    canBuy: isParticipant && event.availableSeats > 0,
    showSoldOut: event.availableSeats <= 0,
    isParticipant,
    isOrganizer,
    loginUrl,
    formatMoney,
    formatStartsAtDisplay,
  };
}

export function registerStoreRoutes(
  app: FastifyInstance,
  dependencies: StoreRouteDependencies,
): void {
  const { pool, purchaseService } = dependencies;

  app.get('/', async (request, reply) => {
    const events = await listPublishedEvents(pool);
    return sendPage(reply, 200, 'home', {
      title: 'Vitrine',
      user: request.user,
      events,
      formatMoney,
      formatStartsAtDisplay,
    });
  });

  app.get('/events/:id', async (request, reply) => {
    const event = await getPublishedEvent(pool, requestParam(request, 'id'));
    if (!event) {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }

    return sendPage(
      reply,
      200,
      'event-detail',
      eventDetailData(event, request.user),
    );
  });

  app.post('/events/:id/purchase', async (request, reply) => {
    const eventId = requestParam(request, 'id');
    const user = await requireParticipant(
      request,
      reply,
      `/events/${encodeURIComponent(eventId)}`,
    );
    if (!user) {
      return reply;
    }

    const event = await getPublishedEvent(pool, eventId);
    if (!event) {
      return sendErrorPage(reply, 404, 'Evento não encontrado');
    }

    const body = requestBody(request);
    const cardNumber =
      typeof body.cardNumber === 'string' ? body.cardNumber : '';

    if (!isValidCardNumber(cardNumber)) {
      return sendPage(
        reply,
        422,
        'event-detail',
        eventDetailData(
          event,
          user,
          'Número do cartão deve ter 16 dígitos',
        ),
      );
    }

    try {
      const result = await purchaseService.purchase({
        eventId,
        buyer: { userId: user.id, buyerEmail: user.email },
        cardNumber,
      });

      return redirect(
        reply,
        `/tickets?purchased=${encodeURIComponent(result.ticket.id)}&status=pending`,
      );
    } catch (error) {
      if (error instanceof PurchaseError) {
        if (error.code === 'invalid_card') {
          return sendPage(
            reply,
            422,
            'event-detail',
            eventDetailData(event, user, error.message),
          );
        }
        if (error.code === 'event_not_available') {
          return sendErrorPage(reply, 404, 'Evento não encontrado');
        }
        if (error.code === 'sold_out') {
          return sendErrorPage(reply, 409, 'Ingressos esgotados');
        }
      }
      throw error;
    }
  });

  app.get('/tickets', async (request, reply) => {
    const user = await requireParticipant(request, reply, '/tickets');
    if (!user) {
      return reply;
    }

    const { rows } = await pool.query<TicketRow>(
      `SELECT t.id, t.event_id, t.code, t.status, t.price_paid_cents,
              t.created_at, e.name AS event_name, e.starts_at
         FROM tickets t
         JOIN events e ON e.id = t.event_id
        WHERE t.user_id = $1
        ORDER BY t.created_at DESC, t.id DESC`,
      [user.id],
    );

    const query = requestQuery(request);
    const purchased =
      typeof query.purchased === 'string' ? query.purchased : null;

    return sendPage(reply, 200, 'tickets', {
      title: 'Meus ingressos',
      user,
      tickets: rows,
      purchased,
      ticketStatusLabel,
      formatMoney,
      formatStartsAtDisplay,
    });
  });
}
