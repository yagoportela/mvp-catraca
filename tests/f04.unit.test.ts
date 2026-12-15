import { describe, expect, it } from 'vitest';
import {
  CHECK_IN_MESSAGES,
  checkInMessage,
  decideCheckIn,
} from '../src/services/checkin';
import { derivePanel, EMPTY_PANEL } from '../src/services/dashboard';

describe('ordem e mensagens de R10', () => {
  it('código inexistente vence qualquer outro estado', () => {
    expect(
      decideCheckIn({
        ticketFound: false,
        eventStatus: 'cancelled',
        ticketStatus: 'pending',
        checkedIn: true,
      }),
    ).toBe('invalid');
    expect(checkInMessage('invalid')).toBe(
      'Ingresso inválido para este evento',
    );
  });

  it('evento cancelado vence status e check-in', () => {
    expect(
      decideCheckIn({
        ticketFound: true,
        eventStatus: 'cancelled',
        ticketStatus: 'pending',
        checkedIn: true,
      }),
    ).toBe('cancelled');
    expect(checkInMessage('cancelled')).toBe('Evento cancelado');
  });

  it('não confirmado vence já utilizado', () => {
    for (const ticketStatus of ['pending', 'declined', 'cancelled', 'refunded']) {
      expect(
        decideCheckIn({
          ticketFound: true,
          eventStatus: 'published',
          ticketStatus,
          checkedIn: true,
        }),
      ).toBe('not_confirmed');
    }
    expect(checkInMessage('not_confirmed')).toBe('Ingresso não confirmado');
  });

  it('confirma a ordem já utilizado e liberado', () => {
    expect(
      decideCheckIn({
        ticketFound: true,
        eventStatus: 'published',
        ticketStatus: 'confirmed',
        checkedIn: true,
      }),
    ).toBe('already_used');
    expect(checkInMessage('already_used')).toBe('Ingresso já utilizado');

    expect(
      decideCheckIn({
        ticketFound: true,
        eventStatus: 'published',
        ticketStatus: 'confirmed',
        checkedIn: false,
      }),
    ).toBe('released');
    expect(checkInMessage('released')).toBe('Entrada liberada');
  });

  it('expõe exatamente as cinco strings normativas', () => {
    expect(CHECK_IN_MESSAGES).toEqual({
      invalid: 'Ingresso inválido para este evento',
      cancelled: 'Evento cancelado',
      not_confirmed: 'Ingresso não confirmado',
      already_used: 'Ingresso já utilizado',
      released: 'Entrada liberada',
    });
  });
});

describe('derivação do painel R12', () => {
  const counts = {
    confirmed: 3,
    pending: 1,
    checkins: 2,
    refunded: 1,
    revenueCents: 45_000,
  };

  it('calcula os seis números para evento publicado', () => {
    expect(derivePanel('published', 10, counts)).toEqual({
      confirmed: 3,
      pending: 1,
      checkins: 2,
      available: 6,
      revenueCents: 45_000,
      refunded: 1,
    });
  });

  it('nunca deixa disponibilidade negativa', () => {
    expect(
      derivePanel('published', 2, {
        ...counts,
        confirmed: 2,
        pending: 1,
      }).available,
    ).toBe(0);
  });

  it('zera o painel cancelado, preservando estornados', () => {
    expect(derivePanel('cancelled', 10, counts)).toEqual({
      confirmed: 0,
      pending: 0,
      checkins: 0,
      available: 0,
      revenueCents: 0,
      refunded: 1,
    });
  });

  it('evento vazio usa a lotação como disponibilidade', () => {
    expect(
      derivePanel('published', 3, {
        confirmed: 0,
        pending: 0,
        checkins: 0,
        refunded: 0,
        revenueCents: 0,
      }).available,
    ).toBe(3);
    expect(EMPTY_PANEL.available).toBe(0);
  });
});
