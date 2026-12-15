const moneyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function formatMoney(cents: number): string {
  return moneyFormatter.format(cents / 100);
}

export function formatStartsAtInput(date: Date): string {
  return date.toISOString().slice(0, 16);
}

export function formatStartsAtDisplay(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export type EventStatus = 'draft' | 'published' | 'cancelled';

const STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export function statusLabel(status: string): string {
  if (status in STATUS_LABELS) {
    return STATUS_LABELS[status as EventStatus];
  }
  return status;
}
