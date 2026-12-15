import { createHash } from 'node:crypto';
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from 'fastify';
import type { Pool } from 'pg';
import {
  parsePartnerPurchaseBody,
  partnerError,
  serializePartnerEvent,
  serializePartnerTicket,
} from '../domain/partner';
import { listPublishedEvents } from '../services/availability';
import {
  PurchaseError,
  type PurchaseService,
} from '../services/purchase';
import { findTicketById } from '../services/tickets';

export interface PartnerApiOptions {
  pool: Pool;
  purchaseService: PurchaseService;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function headerValue(
  request: FastifyRequest,
  name: string,
): string | undefined {
  const value = request.headers[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function requestParam(request: FastifyRequest, name: string): string {
  const params = (request.params ?? {}) as Record<string, unknown>;
  const value = params[name];
  return typeof value === 'string' ? value : '';
}

function errorStatusCode(error: unknown): number {
  if (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number'
  ) {
    return (error as { statusCode: number }).statusCode;
  }
  return 500;
}

async function authorize(
  request: FastifyRequest,
  reply: FastifyReply,
  pool: Pool,
): Promise<boolean> {
  const apiKey = headerValue(request, 'x-api-key');
  if (!apiKey) {
    reply.code(401).send(partnerError('unauthorized'));
    return false;
  }

  const { rows } = await pool.query<{ id: string }>(
    `SELECT id
       FROM partner_api_keys
      WHERE key_hash = $1
      LIMIT 1`,
    [sha256(apiKey)],
  );

  if (!rows[0]) {
    reply.code(401).send(partnerError('unauthorized'));
    return false;
  }

  return true;
}

export async function partnerApiRoutes(
  app: FastifyInstance,
  options: PartnerApiOptions,
): Promise<void> {
  const { pool, purchaseService } = options;

  app.addHook('onRequest', async (request, reply) => {
    const allowed = await authorize(request, reply, pool);
    if (!allowed) {
      return reply;
    }

    if (request.method === 'POST') {
      const contentType = headerValue(request, 'content-type') ?? '';
      if (!contentType.toLowerCase().startsWith('application/json')) {
        return reply.code(422).send(partnerError('invalid_request'));
      }
    }
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (reply.sent) {
      return;
    }

    const status = errorStatusCode(error);

    if (status === 400 || status === 415) {
      return reply.code(422).send(partnerError('invalid_request'));
    }
    if (status === 413) {
      return reply.code(413).send(partnerError('invalid_request'));
    }
    if (status >= 400 && status < 500) {
      return reply
        .code(status)
        .send(partnerError(status === 404 ? 'not_found' : 'invalid_request'));
    }

    request.log.error({ err: error }, 'Erro na API de parceiros');
    return reply.code(500).send(partnerError('internal_error'));
  });

  app.get('/events', async (_request, reply) => {
    const events = await listPublishedEvents(pool);
    const ordered = [...events].sort((left, right) => {
      const byDate = left.starts_at.getTime() - right.starts_at.getTime();
      return byDate !== 0 ? byDate : left.id.localeCompare(right.id);
    });

    return reply.code(200).send(ordered.map(serializePartnerEvent));
  });

  app.post('/events/:eventId/purchases', async (request, reply) => {
    const input = parsePartnerPurchaseBody(request.body);
    if (!input) {
      return reply.code(422).send(partnerError('invalid_request'));
    }

    try {
      const result = await purchaseService.purchase({
        eventId: requestParam(request, 'eventId'),
        buyer: { buyerEmail: input.buyerEmail },
        cardNumber: input.cardNumber,
      });

      return reply.code(202).send({
        ticketId: result.ticket.id,
        code: result.ticket.code,
        status: result.ticket.status,
      });
    } catch (error) {
      if (error instanceof PurchaseError) {
        if (error.code === 'invalid_card') {
          return reply.code(422).send(partnerError('invalid_request'));
        }
        if (error.code === 'event_not_available') {
          return reply.code(404).send(partnerError('event_not_available'));
        }
        if (error.code === 'sold_out') {
          return reply.code(409).send(partnerError('sold_out'));
        }
      }
      throw error;
    }
  });

  app.get('/tickets/:ticketId', async (request, reply) => {
    const ticket = await findTicketById(
      pool,
      requestParam(request, 'ticketId'),
    );
    if (!ticket) {
      return reply.code(404).send(partnerError('ticket_not_found'));
    }

    return reply.code(200).send(serializePartnerTicket(ticket));
  });

  const notFound = async (
    _request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply> => {
    return reply.code(404).send(partnerError('not_found'));
  };

  app.all('/', notFound);
  app.all('/*', notFound);
}
