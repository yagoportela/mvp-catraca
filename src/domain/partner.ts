import type { PublicEvent } from '../services/availability';
import type { TicketRecord } from '../services/tickets';
import { isValidCardNumber } from './card';
import { isValidEmail } from './eventInput';

export interface PartnerPurchaseInput {
  buyerEmail: string;
  cardNumber: string;
}

export interface PartnerEventResponse {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

export interface PartnerTicketResponse {
  ticketId: string;
  code: string;
  eventId: string;
  status: string;
  checkedIn: boolean;
}

export interface PartnerErrorResponse {
  error: string;
}

export function parsePartnerPurchaseBody(
  body: unknown,
): PartnerPurchaseInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }

  const record = body as Record<string, unknown>;
  const buyerEmailRaw = record.buyerEmail;
  const cardNumber = record.cardNumber;

  if (typeof buyerEmailRaw !== 'string' || typeof cardNumber !== 'string') {
    return null;
  }

  const buyerEmail = buyerEmailRaw.trim();
  if (!isValidEmail(buyerEmail) || !isValidCardNumber(cardNumber)) {
    return null;
  }

  return { buyerEmail, cardNumber };
}

export function serializePartnerEvent(
  event: PublicEvent,
): PartnerEventResponse {
  return {
    id: event.id,
    name: event.name,
    startsAt: event.starts_at.toISOString(),
    priceCents: event.price_cents,
    availableSeats: event.availableSeats,
  };
}

export function serializePartnerTicket(
  ticket: TicketRecord,
): PartnerTicketResponse {
  return {
    ticketId: ticket.id,
    code: ticket.code,
    eventId: ticket.event_id,
    status: ticket.status,
    checkedIn: ticket.checked_in_at !== null,
  };
}

export function partnerError(error: string): PartnerErrorResponse {
  return { error };
}
