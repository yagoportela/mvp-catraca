import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createPool } from '../src/db';
import { runMigrations } from '../src/migrations';
import { seedDatabase } from '../src/seed';
import { buildServer } from '../src/app';
import { loadConfig } from '../src/config';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const runIntegration = Boolean(testDatabaseUrl);

interface FormResponse {
  statusCode: number;
  headers: Record<string, string | string[] | number | undefined>;
  body: string;
}

describe.skipIf(!runIntegration)('F04 — integração', () => {
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    const connectionString = testDatabaseUrl ?? '';
    pool = createPool(connectionString);
    await runMigrations(pool, path.join(process.cwd(), 'migrations'));

    const config = loadConfig({
      ...process.env,
      DATABASE_URL: connectionString,
      NODE_ENV: 'test',
      GATEWAY_DELAY_SCALE: '0.01',
    });
    app = await buildServer({ pool, config, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (pool) {
      await pool.end();
    }
  });

  beforeEach(async () => {
    await pool.query(
      'TRUNCATE TABLE tickets, events, sessions, partner_api_keys, users RESTART IDENTITY CASCADE',
    );
    await seedDatabase(pool, 'catraca-partner-key');
  });

  function formBody(values: Record<string, string>): string {
    return new URLSearchParams(values).toString();
  }

  async function postForm(
    url: string,
    values: Record<string, string>,
    cookie?: string,
  ): Promise<FormResponse> {
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
    };
    if (cookie) {
      headers.cookie = cookie;
    }
    return app.inject({
      method: 'POST',
      url,
      payload: formBody(values),
      headers,
    });
  }

  async function getUrl(url: string, cookie?: string): Promise<FormResponse> {
    return app.inject({
      method: 'GET',
      url,
      headers: cookie ? { cookie } : {},
    });
  }

  function sessionCookie(response: FormResponse): string {
    const setCookie = response.headers['set-cookie'];
    const values = (
      Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []
    ).filter((value): value is string => typeof value === 'string');
    const session = values.find((value) =>
      value.startsWith('catraca_session='),
    );
    if (!session) {
      throw new Error(`Cookie de sessão ausente (status ${response.statusCode})`);
    }
    return session.split(';')[0] ?? '';
  }

  async function login(email: string): Promise<string> {
    const response = await postForm('/auth/login', {
      email,
      password: 'catraca123',
    });
    expect(response.statusCode).toBe(303);
    return sessionCookie(response);
  }

  async function createEvent(
    cookie: string,
    overrides: Partial<Record<string, string>> = {},
  ): Promise<string> {
    const response = await postForm(
      '/organizer/events',
      {
        name: 'Evento F04',
        venue: 'Local F04',
        startsAt: '2030-08-01T20:00',
        capacity: '10',
        price: '100.00',
        ...overrides,
      },
      cookie,
    );
    expect(response.statusCode).toBe(303);
    const location = String(response.headers.location ?? '');
    const match = /\/organizer\/events\/([^?]+)\?created=1/.exec(location);
    const eventId = match?.[1];
    if (!eventId) {
      throw new Error(`Redirect inesperado ao criar evento: ${location}`);
    }
    return decodeURIComponent(eventId);
  }

  async function publish(cookie: string, eventId: string): Promise<void> {
    const response = await postForm(
      `/organizer/events/${eventId}/publish`,
      {},
      cookie,
    );
    expect(response.statusCode).toBe(303);
  }

  async function checkin(
    cookie: string,
    eventId: string,
    code: string,
  ): Promise<FormResponse> {
    return postForm(
      `/organizer/events/${eventId}/check-in`,
      { code },
      cookie,
    );
  }

  function panelValue(html: string, name: string): number {
    const match = new RegExp(`data-panel-${name}="(\\d+)"`).exec(html);
    if (!match?.[1]) {
      throw new Error(`Atributo data-panel-${name} ausente.`);
    }
    return Number(match[1]);
  }

  async function participantId(): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'participante@catraca.local'",
    );
    return rows[0]?.id ?? '';
  }

  async function insertTicket(options: {
    eventId: string;
    code: string;
    status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
    priceCents?: number;
    userId?: string | null;
    buyerEmail?: string | null;
    checkedInAt?: Date | null;
  }): Promise<string> {
    const ticketId = `tkt_${options.code}`;
    await pool.query(
      `INSERT INTO tickets
         (id, event_id, user_id, buyer_email, code, status,
          price_paid_cents, checked_in_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        ticketId,
        options.eventId,
        options.userId ?? null,
        options.buyerEmail ?? (options.userId ? null : 'fixture@example.com'),
        options.code,
        options.status,
        options.priceCents ?? 10_000,
        options.checkedInAt ?? null,
      ],
    );
    return ticketId;
  }

  it('exibe check-in e painel vazio na página do dono', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '10' });
    await publish(organizer, eventId);

    const page = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('name="code"');
    for (const attribute of [
      'confirmed',
      'pending',
      'checkins',
      'available',
      'revenue-cents',
      'refunded',
    ]) {
      expect(page.body).toContain(`data-panel-${attribute}="`);
    }
    for (const label of [
      'Confirmados',
      'Pendentes',
      'Check-ins',
      'Vagas disponíveis',
      'Receita',
      'Estornados',
    ]) {
      expect(page.body).toContain(label);
    }

    expect(panelValue(page.body, 'confirmed')).toBe(0);
    expect(panelValue(page.body, 'pending')).toBe(0);
    expect(panelValue(page.body, 'checkins')).toBe(0);
    expect(panelValue(page.body, 'available')).toBe(10);
    expect(panelValue(page.body, 'revenue-cents')).toBe(0);
    expect(panelValue(page.body, 'refunded')).toBe(0);
  });

  it('aplica as cinco mensagens de R10 e atualiza o painel', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const pid = await participantId();
    const eventId = await createEvent(organizer, { capacity: '10' });
    await publish(organizer, eventId);

    const otherEvent = await createEvent(organizer, {
      name: 'F04 outro evento',
      capacity: '2',
    });
    await publish(organizer, otherEvent);
    await insertTicket({
      eventId: otherEvent,
      code: 'O1000001',
      status: 'confirmed',
      userId: pid,
    });

    const c1 = await insertTicket({
      eventId,
      code: 'C1000001',
      status: 'confirmed',
      userId: pid,
      priceCents: 10_000,
    });
    await insertTicket({
      eventId,
      code: 'C2000002',
      status: 'confirmed',
      userId: pid,
      priceCents: 15_000,
      checkedInAt: new Date(),
    });
    await insertTicket({
      eventId,
      code: 'C3000003',
      status: 'pending',
      userId: pid,
    });
    await insertTicket({
      eventId,
      code: 'C4000004',
      status: 'declined',
    });
    await insertTicket({
      eventId,
      code: 'C5000005',
      status: 'cancelled',
    });
    await insertTicket({
      eventId,
      code: 'C6000006',
      status: 'refunded',
    });
    await insertTicket({
      eventId,
      code: 'C7000007',
      status: 'confirmed',
      priceCents: 20_000,
    });

    const initial = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(panelValue(initial.body, 'confirmed')).toBe(3);
    expect(panelValue(initial.body, 'pending')).toBe(1);
    expect(panelValue(initial.body, 'checkins')).toBe(1);
    expect(panelValue(initial.body, 'available')).toBe(6);
    expect(panelValue(initial.body, 'revenue-cents')).toBe(45_000);
    expect(panelValue(initial.body, 'refunded')).toBe(1);

    const invalidOther = await checkin(organizer, eventId, 'O1000001');
    expect(invalidOther.statusCode).toBe(200);
    expect(invalidOther.body).toContain(
      'Ingresso inválido para este evento',
    );

    const invalidMissing = await checkin(organizer, eventId, 'ZZZZZZZZ');
    expect(invalidMissing.body).toContain(
      'Ingresso inválido para este evento',
    );

    const invalidEmpty = await checkin(organizer, eventId, '');
    expect(invalidEmpty.body).toContain(
      'Ingresso inválido para este evento',
    );

    const notConfirmed = await checkin(organizer, eventId, 'C3000003');
    expect(notConfirmed.body).toContain('Ingresso não confirmado');
    for (const code of ['C4000004', 'C5000005', 'C6000006']) {
      const response = await checkin(organizer, eventId, code);
      expect(response.body).toContain('Ingresso não confirmado');
    }

    const alreadyUsed = await checkin(organizer, eventId, 'C2000002');
    expect(alreadyUsed.body).toContain('Ingresso já utilizado');

    const released = await checkin(organizer, eventId, 'C1000001');
    expect(released.statusCode).toBe(200);
    expect(released.body).toContain('Entrada liberada');
    expect(released.body).toContain('data-checkin-message="Entrada liberada"');

    const checked = await pool.query<{
      status: string;
      checked_in_at: Date | null;
      price_paid_cents: number;
    }>(
      'SELECT status, checked_in_at, price_paid_cents FROM tickets WHERE id = $1',
      [c1],
    );
    expect(checked.rows[0]?.status).toBe('confirmed');
    expect(checked.rows[0]?.checked_in_at).not.toBeNull();
    expect(checked.rows[0]?.price_paid_cents).toBe(10_000);

    const afterFirst = await getUrl(
      `/organizer/events/${eventId}`,
      organizer,
    );
    expect(panelValue(afterFirst.body, 'checkins')).toBe(2);
    expect(panelValue(afterFirst.body, 'confirmed')).toBe(3);
    expect(panelValue(afterFirst.body, 'revenue-cents')).toBe(45_000);

    const partnerReleased = await checkin(organizer, eventId, 'C7000007');
    expect(partnerReleased.body).toContain('Entrada liberada');

    const afterPartner = await getUrl(
      `/organizer/events/${eventId}`,
      organizer,
    );
    expect(panelValue(afterPartner.body, 'checkins')).toBe(3);
    expect(panelValue(afterPartner.body, 'confirmed')).toBe(3);
    expect(panelValue(afterPartner.body, 'revenue-cents')).toBe(45_000);

    const repeat = await checkin(organizer, eventId, 'C1000001');
    expect(repeat.body).toContain('Ingresso já utilizado');

    const channels = await pool.query<{
      participant: number;
      partner: number;
    }>(
      `SELECT count(*) FILTER (WHERE user_id IS NOT NULL)::int AS participant,
              count(*) FILTER (WHERE user_id IS NULL)::int AS partner
         FROM tickets
        WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    expect(channels.rows[0]).toEqual({ participant: 2, partner: 1 });
  });

  it('mantém receita pelo preço pago mesmo após mudar o preço do evento', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const pid = await participantId();
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);

    await insertTicket({
      eventId,
      code: 'R1000001',
      status: 'confirmed',
      userId: pid,
      priceCents: 10_000,
    });
    await insertTicket({
      eventId,
      code: 'R2000002',
      status: 'confirmed',
      priceCents: 15_000,
    });
    await insertTicket({
      eventId,
      code: 'R3000003',
      status: 'refunded',
      priceCents: 99_900,
    });

    const edit = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Evento F04',
        venue: 'Local F04',
        startsAt: '2030-08-01T20:00',
        capacity: '5',
        price: '999.00',
      },
      organizer,
    );
    expect(edit.statusCode).toBe(303);

    const page = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(panelValue(page.body, 'revenue-cents')).toBe(25_000);
    expect(panelValue(page.body, 'refunded')).toBe(1);
    expect(panelValue(page.body, 'confirmed')).toBe(2);
  });

  it('ordem em evento cancelado: inválido antes de cancelado', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F04 cancelado',
      capacity: '2',
    });
    await publish(organizer, eventId);
    await insertTicket({
      eventId,
      code: 'X1000001',
      status: 'confirmed',
      buyerEmail: 'cancel@example.com',
    });

    await pool.query(
      "UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1",
      [eventId],
    );
    await pool.query(
      "UPDATE tickets SET status = 'refunded' WHERE code = 'X1000001'",
    );

    const invalid = await checkin(organizer, eventId, 'O1000001');
    expect(invalid.statusCode).toBe(200);
    expect(invalid.body).toContain('Ingresso inválido para este evento');

    const cancelled = await checkin(organizer, eventId, 'X1000001');
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.body).toContain('Evento cancelado');
    expect(cancelled.body).toContain('data-checkin-message="Evento cancelado"');

    const page = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Evento cancelado');
    expect(panelValue(page.body, 'confirmed')).toBe(0);
    expect(panelValue(page.body, 'pending')).toBe(0);
    expect(panelValue(page.body, 'checkins')).toBe(0);
    expect(panelValue(page.body, 'available')).toBe(0);
    expect(panelValue(page.body, 'revenue-cents')).toBe(0);
    expect(panelValue(page.body, 'refunded')).toBe(1);

    const checked = await pool.query<{ checked_in_at: Date | null }>(
      "SELECT checked_in_at FROM tickets WHERE code = 'X1000001'",
    );
    expect(checked.rows[0]?.checked_in_at).toBeNull();
  });

  it('suporta 10 check-ins concorrentes no mesmo código', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const pid = await participantId();
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);
    await insertTicket({
      eventId,
      code: 'Q1000001',
      status: 'confirmed',
      userId: pid,
    });

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        checkin(organizer, eventId, 'Q1000001'),
      ),
    );
    ensureAll200(responses);
    const released = responses.filter((response) =>
      response.body.includes('Entrada liberada'),
    );
    const alreadyUsed = responses.filter((response) =>
      response.body.includes('Ingresso já utilizado'),
    );
    expect(released).toHaveLength(1);
    expect(alreadyUsed).toHaveLength(9);

    const ticket = await pool.query<{
      status: string;
      checked_in_count: number;
    }>(
      `SELECT status,
              count(*) FILTER (WHERE checked_in_at IS NOT NULL)::int AS checked_in_count
         FROM tickets
        WHERE event_id = $1
        GROUP BY status`,
      [eventId],
    );
    expect(ticket.rows[0]?.status).toBe('confirmed');
    expect(ticket.rows[0]?.checked_in_count).toBe(1);
  });

  it('isola check-in e painel por organizador e papel', async () => {
    const organizerA = await login('organizador.a@catraca.local');
    const organizerB = await login('organizador.b@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizerA, {
      name: 'F04 privado',
      capacity: '3',
    });
    await publish(organizerA, eventId);
    await insertTicket({
      eventId,
      code: 'PRIV0001',
      status: 'confirmed',
      buyerEmail: 'private@example.com',
    });

    expect((await getUrl(`/organizer/events/${eventId}`, organizerA)).statusCode)
      .toBe(200);

    const bPage = await getUrl(`/organizer/events/${eventId}`, organizerB);
    expect(bPage.statusCode).toBe(404);
    expect(bPage.body).not.toContain('F04 privado');

    const bCheckin = await checkin(organizerB, eventId, 'PRIV0001');
    expect(bCheckin.statusCode).toBe(404);

    const pPage = await getUrl(`/organizer/events/${eventId}`, participant);
    expect(pPage.statusCode).toBe(403);
    expect(pPage.body).not.toContain('F04 privado');

    const pCheckin = await checkin(participant, eventId, 'PRIV0001');
    expect(pCheckin.statusCode).toBe(403);

    const visitorPage = await getUrl(`/organizer/events/${eventId}`);
    expect(visitorPage.statusCode).toBe(303);
    expect(String(visitorPage.headers.location)).toContain('/auth/login');

    const visitorCheckin = await postForm(
      `/organizer/events/${eventId}/check-in`,
      { code: 'PRIV0001' },
    );
    expect(visitorCheckin.statusCode).toBe(303);
    expect(String(visitorCheckin.headers.location)).toContain('/auth/login');

    const ticket = await pool.query<{ checked_in_at: Date | null }>(
      "SELECT checked_in_at FROM tickets WHERE code = 'PRIV0001'",
    );
    expect(ticket.rows[0]?.checked_in_at).toBeNull();
  });

  it('mostra painel vazio com disponibilidade igual à lotação', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F04 vazio',
      capacity: '3',
    });
    await publish(organizer, eventId);

    const page = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(page.statusCode).toBe(200);
    expect(panelValue(page.body, 'confirmed')).toBe(0);
    expect(panelValue(page.body, 'pending')).toBe(0);
    expect(panelValue(page.body, 'checkins')).toBe(0);
    expect(panelValue(page.body, 'available')).toBe(3);
    expect(panelValue(page.body, 'revenue-cents')).toBe(0);
    expect(panelValue(page.body, 'refunded')).toBe(0);
  });
});

function ensureAll200(responses: FormResponse[]): void {
  for (const response of responses) {
    expect(response.statusCode).toBe(200);
  }
}
