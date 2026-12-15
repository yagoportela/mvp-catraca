export interface EventFormValues {
  name: string;
  venue: string;
  startsAt: string;
  capacity: string;
  price: string;
}

export interface ValidEventInput {
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
}

export type EventInputResult =
  | { ok: true; value: ValidEventInput; values: EventFormValues }
  | { ok: false; errors: Record<string, string>; values: EventFormValues };

export interface RegisterFormValues {
  name: string;
  email: string;
}

export type RegisterInputResult =
  | { ok: true; value: { name: string; email: string; password: string } }
  | { ok: false; errors: Record<string, string>; values: RegisterFormValues };

const MAX_NAME_LENGTH = 200;
const MAX_VENUE_LENGTH = 200;
const MAX_USER_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;

function readField(body: unknown, key: string): string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return '';
  }
  const value = (body as Record<string, unknown>)[key];
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined || value === null) {
    return '';
  }
  return String(value);
}

export function eventFormValues(body: unknown): EventFormValues {
  return {
    name: readField(body, 'name'),
    venue: readField(body, 'venue'),
    startsAt: readField(body, 'startsAt'),
    capacity: readField(body, 'capacity'),
    price: readField(body, 'price'),
  };
}

export function parseStartsAt(rawValue: string): Date | null {
  const raw = rawValue.trim();
  if (raw === '') {
    return null;
  }

  const localMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    raw,
  );
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]);
    const second = Number(localMatch[6] ?? '0');
    const date = new Date(
      Date.UTC(year, month - 1, day, hour, minute, second, 0),
    );

    const valid =
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day &&
      date.getUTCHours() === hour &&
      date.getUTCMinutes() === minute &&
      date.getUTCSeconds() === second;

    return valid ? date : null;
  }

  const timestamp = Date.parse(raw);
  if (Number.isNaN(timestamp)) {
    return null;
  }
  return new Date(timestamp);
}

export function parsePriceToCents(rawValue: string): number | null {
  const raw = rawValue.trim();
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(raw);
  if (!match) {
    return null;
  }

  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const cents = whole * 100 + fraction;

  if (!Number.isSafeInteger(cents) || cents <= 0) {
    return null;
  }
  return cents;
}

export function parseCapacity(rawValue: string): number | null {
  const raw = rawValue.trim();
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const capacity = Number(raw);
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    return null;
  }
  return capacity;
}

export function parseEventInput(
  body: unknown,
  now: Date = new Date(),
): EventInputResult {
  const values = eventFormValues(body);
  const errors: Record<string, string> = {};

  const name = values.name.trim();
  if (name.length === 0) {
    errors.name = 'Nome é obrigatório';
  } else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `Nome deve ter no máximo ${MAX_NAME_LENGTH} caracteres`;
  }

  const venue = values.venue.trim();
  if (venue.length === 0) {
    errors.venue = 'Local é obrigatório';
  } else if (venue.length > MAX_VENUE_LENGTH) {
    errors.venue = `Local deve ter no máximo ${MAX_VENUE_LENGTH} caracteres`;
  }

  const startsAt = parseStartsAt(values.startsAt);
  if (!startsAt) {
    errors.startsAt = 'Data de início inválida';
  } else if (startsAt.getTime() <= now.getTime()) {
    errors.startsAt = 'Data de início deve estar no futuro';
  }

  const capacity = parseCapacity(values.capacity);
  if (capacity === null) {
    errors.capacity =
      'Lotação deve ser um número inteiro maior ou igual a 1';
  }

  const priceCents = parsePriceToCents(values.price);
  if (priceCents === null) {
    errors.price =
      'Preço deve ser maior que zero e ter no máximo duas casas decimais';
  }

  if (
    Object.keys(errors).length > 0 ||
    !startsAt ||
    capacity === null ||
    priceCents === null
  ) {
    return { ok: false, errors, values };
  }

  return {
    ok: true,
    values,
    value: { name, venue, startsAt, capacity, priceCents },
  };
}

export function normalizeEmail(rawValue: string): string {
  return rawValue.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return (
    email.length > 0 &&
    email.length <= MAX_EMAIL_LENGTH &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

export function parseRegistration(body: unknown): RegisterInputResult {
  const name = readField(body, 'name').trim();
  const email = normalizeEmail(readField(body, 'email'));
  const password = readField(body, 'password');
  const errors: Record<string, string> = {};

  if (name.length === 0) {
    errors.name = 'Nome é obrigatório';
  } else if (name.length > MAX_USER_NAME_LENGTH) {
    errors.name = `Nome deve ter no máximo ${MAX_USER_NAME_LENGTH} caracteres`;
  }

  if (!isValidEmail(email)) {
    errors.email = 'E-mail inválido';
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Senha deve ter no mínimo ${MIN_PASSWORD_LENGTH} caracteres`;
  } else if (password.length > MAX_PASSWORD_LENGTH) {
    errors.password = `Senha deve ter no máximo ${MAX_PASSWORD_LENGTH} caracteres`;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors, values: { name, email } };
  }

  return { ok: true, value: { name, email, password } };
}

export function safeNextPath(rawValue: unknown): string | null {
  if (typeof rawValue !== 'string') {
    return null;
  }
  const value = rawValue.trim();
  if (value.length === 0) {
    return null;
  }
  if (!value.startsWith('/')) {
    return null;
  }
  if (value.startsWith('//')) {
    return null;
  }
  if (value.includes('\\') || /[\r\n]/.test(value)) {
    return null;
  }
  return value;
}
