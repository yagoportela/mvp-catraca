import { describe, expect, it } from 'vitest';
import { isValidCardNumber } from '../src/domain/card';
import {
  decideCard,
  planGateway,
} from '../src/gateway/simulator';
import { ticketCode } from '../src/ids';
import { availableSeatsFor } from '../src/services/availability';
import { loadConfig } from '../src/config';

describe('cartão', () => {
  it('exige exatamente 16 dígitos', () => {
    expect(isValidCardNumber('4000000000000001')).toBe(true);
    expect(isValidCardNumber('123')).toBe(false);
    expect(isValidCardNumber('4000 0000 0000 0001')).toBe(false);
    expect(isValidCardNumber('40000000000000011')).toBe(false);
    expect(isValidCardNumber('400000000000000a')).toBe(false);
    expect(isValidCardNumber('')).toBe(false);
  });
});

describe('decisão do gateway', () => {
  it('mapeia os finais 0001–0004 e o padrão', () => {
    expect(decideCard('4000000000000001')).toMatchObject({
      outcome: 'approved',
      minDelayMs: 2_000,
      maxDelayMs: 5_000,
    });
    expect(decideCard('4000000000000002')).toMatchObject({
      outcome: 'declined',
      minDelayMs: 2_000,
      maxDelayMs: 5_000,
    });
    expect(decideCard('4000000000000003')).toMatchObject({
      outcome: 'approved',
      minDelayMs: 30_000,
      maxDelayMs: 40_000,
    });
    expect(decideCard('4000000000000004')).toMatchObject({
      outcome: 'declined',
      minDelayMs: 30_000,
      maxDelayMs: 40_000,
    });
    expect(decideCard('4000000000009999')).toMatchObject({
      outcome: 'declined',
      minDelayMs: 2_000,
      maxDelayMs: 5_000,
    });
  });

  it('escala as faixas e mantém o delay no intervalo', () => {
    const fast = planGateway('4000000000000001', 0.001, (min, max) => min);
    expect(fast).toEqual({ outcome: 'approved', delayMs: 2 });

    const slow = planGateway('4000000000000004', 0.001, (min, max) => max);
    expect(slow).toEqual({ outcome: 'declined', delayMs: 40 });

    const plan = planGateway('4000000000000001', 1);
    expect(plan.delayMs).toBeGreaterThanOrEqual(2_000);
    expect(plan.delayMs).toBeLessThanOrEqual(5_000);
  });

  it('rejeita escala inválida na configuração', () => {
    expect(() =>
      loadConfig({ ...process.env, GATEWAY_DELAY_SCALE: '0' }),
    ).toThrow(/GATEWAY_DELAY_SCALE/);
    expect(() =>
      loadConfig({ ...process.env, GATEWAY_DELAY_SCALE: '-1' }),
    ).toThrow(/GATEWAY_DELAY_SCALE/);
    expect(loadConfig({ ...process.env, GATEWAY_DELAY_SCALE: '1' }).gatewayDelayScale).toBe(1);
  });
});

describe('código de ingresso', () => {
  it('tem 8 caracteres A-Z0-9 e é aleatório', () => {
    const codes = new Set(Array.from({ length: 200 }, () => ticketCode(8)));
    expect(codes.size).toBe(200);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z0-9]{8}$/);
    }
  });
});

describe('disponibilidade', () => {
  it('desconta pendentes/confirmados e zera cancelado', () => {
    expect(availableSeatsFor('published', 5, 0)).toBe(5);
    expect(availableSeatsFor('published', 5, 2)).toBe(3);
    expect(availableSeatsFor('published', 5, 7)).toBe(0);
    expect(availableSeatsFor('cancelled', 5, 0)).toBe(0);
    expect(availableSeatsFor('draft', 5, 0)).toBe(5);
  });
});
