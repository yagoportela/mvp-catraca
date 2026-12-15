import { describe, expect, it } from 'vitest';
import { decideCancellation } from '../src/services/cancellation';

describe('máquina de estados do cancelamento', () => {
  it('só cancela evento publicado', () => {
    expect(decideCancellation('published')).toBe('cancelled');
  });

  it('não cancela rascunho', () => {
    expect(decideCancellation('draft')).toBe('not_published');
  });

  it('é idempotente para evento já cancelado', () => {
    expect(decideCancellation('cancelled')).toBe('already_cancelled');
  });

  it('evento inexistente retorna não encontrado', () => {
    expect(decideCancellation(null)).toBe('not_found');
  });

  it('estado inesperado não é cancelável', () => {
    expect(decideCancellation('bogus')).toBe('not_published');
  });
});
