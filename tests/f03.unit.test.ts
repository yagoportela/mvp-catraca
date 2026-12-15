import { describe, expect, it } from 'vitest';
import {
  parsePartnerPurchaseBody,
  partnerError,
  serializePartnerEvent,
  serializePartnerTicket,
} from '../src/domain/partner';
import type { PublicEvent } from '../src/services/availability';
import type { TicketRecord } from '../src/services/tickets';

describe('corpo de compra do parceiro', () => {
  it('aceita e-mail válido, cartão de 16 dígitos e campos extras', () => {
    const parsed = parsePartnerPurchaseBody({
      buyerEmail: '  ana@example.com ',
      cardNumber: '4000000000000001',
      extra: 'ignorado',
    });
    expect(parsed).toEqual({
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
    });
  });

  it('rejeita corpo ausente, nulo, array e tipos errados', () => {
    expect(parsePartnerPurchaseBody(undefined)).toBeNull();
    expect(parsePartnerPurchaseBody(null)).toBeNull();
    expect(parsePartnerPurchaseBody([])).toBeNull();
    expect(
      parsePartnerPurchaseBody({
        buyerEmail: 123,
        cardNumber: '4000000000000001',
      }),
    ).toBeNull();
    expect(
      parsePartnerPurchaseBody({
        buyerEmail: 'ana@example.com',
        cardNumber: 4000000000000001,
      }),
    ).toBeNull();
  });

  it('rejeita e-mail ou cartão inválidos e campos ausentes', () => {
    const invalid = [
      {},
      { buyerEmail: '', cardNumber: '4000000000000001' },
      { buyerEmail: 'email-invalido', cardNumber: '4000000000000001' },
      { buyerEmail: 'ana@example.com', cardNumber: '123' },
      { buyerEmail: 'ana@example.com', cardNumber: '400000000000000' },
      { buyerEmail: 'ana@example.com', cardNumber: '40000000000000011' },
      { buyerEmail: 'ana@example.com', cardNumber: '400000000000000a' },
      { buyerEmail: 'ana@example.com', cardNumber: '4000 0000 0000 0001' },
    ];

    for (const body of invalid) {
      expect(parsePartnerPurchaseBody(body)).toBeNull();
    }
  });
});

describe('serialização da API de parceiros', () => {
  it('serializa evento com exatamente os cinco campos e tipos corretos', () => {
    const event: PublicEvent = {
      id: 'evt_1',
      name: 'Jazz',
      starts_at: new Date('2030-12-05T21:00:00-03:00'),
      venue: 'Porão',
      capacity: 5,
      price_cents: 10_000,
      occupied: 3,
      availableSeats: 2,
    };

    const serialized = serializePartnerEvent(event);
    expect(Object.keys(serialized).sort()).toEqual([
      'availableSeats',
      'id',
      'name',
      'priceCents',
      'startsAt',
    ]);
    expect(serialized.startsAt).toBe('2030-12-06T00:00:00.000Z');
    expect(serialized.priceCents).toBe(10_000);
    expect(serialized.availableSeats).toBe(2);
    expect(serialized).not.toHaveProperty('venue');
    expect(serialized).not.toHaveProperty('status');
  });

  it('serializa ticket com checkedIn booleano e sem campos internos', () => {
    const ticket: TicketRecord = {
      id: 'tkt_1',
      code: 'ABC12345',
      event_id: 'evt_1',
      status: 'confirmed',
      checked_in_at: null,
    };

    const serialized = serializePartnerTicket(ticket);
    expect(Object.keys(serialized).sort()).toEqual([
      'checkedIn',
      'code',
      'eventId',
      'status',
      'ticketId',
    ]);
    expect(serialized.checkedIn).toBe(false);
    expect(serialized).not.toHaveProperty('buyerEmail');
    expect(serialized).not.toHaveProperty('pricePaidCents');

    expect(
      serializePartnerTicket({ ...ticket, checked_in_at: new Date() }).checkedIn,
    ).toBe(true);
  });

  it('produz o envelope de erro exato', () => {
    expect(partnerError('unauthorized')).toEqual({ error: 'unauthorized' });
    expect(partnerError('sold_out')).toEqual({ error: 'sold_out' });
  });
});
