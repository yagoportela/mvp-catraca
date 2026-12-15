import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { withTransaction } from '../db';
import { isValidCardNumber } from '../domain/card';
import { opaqueId, ticketCode } from '../ids';
import {
  planGateway,
  type GatewayPlan,
  type SimulatedGateway,
} from '../gateway/simulator';
import { countOccupiedSeats } from './availability';

export type PurchaseErrorCode =
  | 'invalid_card'
  | 'event_not_available'
  | 'sold_out';

export class PurchaseError extends Error {
  constructor(
    public readonly code: PurchaseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PurchaseError';
  }
}

export interface PurchaseBuyer {
  userId?: string;
  buyerEmail?: string;
}

export interface PurchaseInput {
  eventId: string;
  buyer: PurchaseBuyer;
  cardNumber: string;
}

export interface PurchasedTicket {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string | null;
  code: string;
  status: 'pending';
  pricePaidCents: number;
}

export interface PurchaseResult {
  ticket: PurchasedTicket;
  gatewayPlan: GatewayPlan;
}

export interface PurchaseDependencies {
  pool: Pool;
  gateway: Pick<SimulatedGateway, 'schedule'>;
  gatewayDelayScale: number;
  logger?: FastifyBaseLogger;
}

export interface PurchaseService {
  purchase(input: PurchaseInput): Promise<PurchaseResult>;
}

interface LockedEventRow {
  id: string;
  status: 'draft' | 'published' | 'cancelled';
  capacity: number;
  price_cents: number;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

export function createPurchaseService(
  dependencies: PurchaseDependencies,
): PurchaseService {
  return {
    purchase: (input) => purchaseTicket(dependencies, input),
  };
}

export async function purchaseTicket(
  dependencies: PurchaseDependencies,
  input: PurchaseInput,
): Promise<PurchaseResult> {
  if (!isValidCardNumber(input.cardNumber)) {
    throw new PurchaseError(
      'invalid_card',
      'Número do cartão deve ter 16 dígitos',
    );
  }

  if (!input.buyer.userId && !input.buyer.buyerEmail) {
    throw new Error('Comprador sem usuário ou e-mail.');
  }

  const gatewayPlan = planGateway(
    input.cardNumber,
    dependencies.gatewayDelayScale,
  );

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const ticketId = opaqueId('tkt');
    const code = ticketCode(8);

    try {
      const ticket = await withTransaction(
        dependencies.pool,
        async (client) => {
          const { rows } = await client.query<LockedEventRow>(
            `SELECT id, status, capacity, price_cents
               FROM events
              WHERE id = $1
              FOR UPDATE`,
            [input.eventId],
          );
          const event = rows[0];

          if (!event || event.status !== 'published') {
            throw new PurchaseError(
              'event_not_available',
              'Evento não disponível',
            );
          }

          const occupied = await countOccupiedSeats(client, event.id);
          if (occupied >= event.capacity) {
            throw new PurchaseError('sold_out', 'Ingressos esgotados');
          }

          const insert = await client.query<{
            id: string;
            event_id: string;
            code: string;
            status: 'pending';
            price_paid_cents: number;
          }>(
            `INSERT INTO tickets
               (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
             VALUES ($1, $2, $3, $4, $5, 'pending', $6)
             RETURNING id, event_id, code, status, price_paid_cents`,
            [
              ticketId,
              event.id,
              input.buyer.userId ?? null,
              input.buyer.buyerEmail ?? null,
              code,
              event.price_cents,
            ],
          );

          const inserted = insert.rows[0];
          if (!inserted) {
            throw new Error('Ingresso não inserido.');
          }

          return {
            id: inserted.id,
            eventId: inserted.event_id,
            userId: input.buyer.userId ?? null,
            buyerEmail: input.buyer.buyerEmail ?? null,
            code: inserted.code,
            status: inserted.status,
            pricePaidCents: inserted.price_paid_cents,
          } satisfies PurchasedTicket;
        },
      );

      try {
        dependencies.gateway.schedule(ticket.id, gatewayPlan);
      } catch (error) {
        dependencies.logger?.error(
          { err: error, ticketId: ticket.id },
          'Falha ao agendar o gateway; ingresso permanece pendente',
        );
        throw error;
      }

      dependencies.logger?.info(
        { ticketId: ticket.id, eventId: ticket.eventId },
        'Compra criada',
      );

      return { ticket, gatewayPlan };
    } catch (error) {
      if (isUniqueViolation(error) && attempt === 0) {
        continue;
      }
      throw error;
    }
  }

  throw new Error('Não foi possível gerar um código único de ingresso.');
}
