import { describe, expect, it } from 'vitest';
import {
  normalizeEmail,
  parseCapacity,
  parseEventInput,
  parsePriceToCents,
  parseRegistration,
  parseStartsAt,
  safeNextPath,
} from '../src/domain/eventInput';
import { hashPassword, verifyPassword } from '../src/auth/password';
import { opaqueId, ticketCode } from '../src/ids';
import { formatMoney, statusLabel } from '../src/domain/format';

describe('preço', () => {
  it('converte reais para centavos', () => {
    expect(parsePriceToCents('100')).toBe(10_000);
    expect(parsePriceToCents('100.00')).toBe(10_000);
    expect(parsePriceToCents('100,00')).toBe(10_000);
    expect(parsePriceToCents('1,5')).toBe(150);
    expect(parsePriceToCents('0.01')).toBe(1);
  });

  it('rejeita zero, negativos, texto e mais de duas casas', () => {
    expect(parsePriceToCents('0')).toBeNull();
    expect(parsePriceToCents('-1')).toBeNull();
    expect(parsePriceToCents('100.001')).toBeNull();
    expect(parsePriceToCents('1,234')).toBeNull();
    expect(parsePriceToCents('abc')).toBeNull();
    expect(parsePriceToCents('')).toBeNull();
    expect(parsePriceToCents('1.2.3')).toBeNull();
  });
});

describe('lotação', () => {
  it('aceita inteiro maior ou igual a 1', () => {
    expect(parseCapacity('1')).toBe(1);
    expect(parseCapacity('3')).toBe(3);
    expect(parseCapacity('0003')).toBe(3);
  });

  it('rejeita zero, fração, negativo e texto', () => {
    expect(parseCapacity('0')).toBeNull();
    expect(parseCapacity('1.5')).toBeNull();
    expect(parseCapacity('-1')).toBeNull();
    expect(parseCapacity('abc')).toBeNull();
    expect(parseCapacity('')).toBeNull();
  });
});

describe('data de início', () => {
  it('interpreta YYYY-MM-DDTHH:mm como UTC', () => {
    const date = parseStartsAt('2030-01-15T21:00');
    expect(date?.toISOString()).toBe('2030-01-15T21:00:00.000Z');
  });

  it('aceita ISO 8601 com offset', () => {
    const date = parseStartsAt('2030-01-15T21:00:00-03:00');
    expect(date?.toISOString()).toBe('2030-01-16T00:00:00.000Z');
  });

  it('rejeita datas inválidas', () => {
    expect(parseStartsAt('2030-02-31T10:00')).toBeNull();
    expect(parseStartsAt('ontem')).toBeNull();
    expect(parseStartsAt('')).toBeNull();
  });
});

describe('evento', () => {
  const base = {
    name: 'Jazz no Porão',
    venue: 'Porão',
    startsAt: '2030-01-15T21:00',
    capacity: '2',
    price: '100.00',
  };

  it('aceita entrada válida e normaliza campos', () => {
    const result = parseEventInput(
      { ...base, name: '  Jazz no Porão  ' },
      new Date('2026-12-13T00:00:00Z'),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('Jazz no Porão');
      expect(result.value.capacity).toBe(2);
      expect(result.value.priceCents).toBe(10_000);
    }
  });

  it('rejeita data passada', () => {
    const result = parseEventInput(
      { ...base, startsAt: '2020-01-01T10:00' },
      new Date('2026-12-13T00:00:00Z'),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.startsAt).toContain('futuro');
    }
  });

  it('rejeita campos obrigatórios e valores inválidos', () => {
    const cases = [
      { ...base, name: '' },
      { ...base, venue: '' },
      { ...base, capacity: '0' },
      { ...base, capacity: '1.5' },
      { ...base, price: '0' },
      { ...base, price: '100.001' },
    ];

    for (const body of cases) {
      const result = parseEventInput(body, new Date('2026-12-13T00:00:00Z'));
      expect(result.ok).toBe(false);
    }
  });
});

describe('cadastro e redirecionamento', () => {
  it('normaliza e-mail e valida cadastro', () => {
    expect(normalizeEmail('  Ana@Example.COM ')).toBe('ana@example.com');

    const valid = parseRegistration({
      name: 'Ana',
      email: 'ana@example.com',
      password: 'catraca123',
    });
    expect(valid.ok).toBe(true);

    const invalid = parseRegistration({
      name: '',
      email: 'invalido',
      password: '123',
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.name).toBeTruthy();
      expect(invalid.errors.email).toBeTruthy();
      expect(invalid.errors.password).toBeTruthy();
    }
  });

  it('aceita apenas caminho local no next', () => {
    expect(safeNextPath('/organizer/events')).toBe('/organizer/events');
    expect(safeNextPath('https://evil.example')).toBeNull();
    expect(safeNextPath('//evil.example')).toBeNull();
    expect(safeNextPath('/\\evil.example')).toBeNull();
    expect(safeNextPath('')).toBeNull();
    expect(safeNextPath(null)).toBeNull();
  });
});

describe('senha', () => {
  it('gera hash scrypt e verifica em tempo constante', async () => {
    const hash = await hashPassword('catraca123');
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(hash).not.toContain('catraca123');
    await expect(verifyPassword('catraca123', hash)).resolves.toBe(true);
    await expect(verifyPassword('senha-errada', hash)).resolves.toBe(false);
  });

  it('rejeita hash malformado sem lançar', async () => {
    await expect(verifyPassword('catraca123', 'texto-puro')).resolves.toBe(false);
    await expect(verifyPassword('catraca123', '')).resolves.toBe(false);
  });
});

describe('identificadores e formatação', () => {
  it('gera IDs opacos com prefixo', () => {
    const first = opaqueId('evt');
    const second = opaqueId('evt');
    expect(first.startsWith('evt_')).toBe(true);
    expect(first).not.toBe(second);
  });

  it('gera códigos de ingresso distintos', () => {
    const codes = new Set(Array.from({ length: 100 }, () => ticketCode()));
    expect(codes.size).toBe(100);
  });

  it('formata status e dinheiro', () => {
    expect(statusLabel('draft')).toBe('rascunho');
    expect(statusLabel('published')).toBe('publicado');
    expect(statusLabel('cancelled')).toBe('cancelado');
    expect(formatMoney(10_000)).toContain('100,00');
  });
});
