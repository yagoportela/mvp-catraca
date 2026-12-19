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
const API_KEY = 'catraca-partner-key';

interface FormResponse {
  statusCode: number;
  headers: Record<string, string | string[] | number | undefined>;
  body: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe.skipIf(!runIntegration)('F05 — integração', () => {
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
    await seedDatabase(pool, API_KEY);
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
        name: 'Evento F05',
        venue: 'Local F05',
        startsAt: '2030-09-01T20:00',
        capacity: '5',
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

  async function cancel(
    cookie: string,
    eventId: string,
  ): Promise<FormResponse> {
    return postForm(`/organizer/events/${eventId}/cancel`, {}, cookie);
  }

  async function webPurchase(
    cookie: string,
    eventId: string,
    cardNumber = '4000000000000001',
  ): Promise<FormResponse> {
    return postForm(`/events/${eventId}/purchase`, { cardNumber }, cookie);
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

  async function apiGet(path: string): Promise<FormResponse> {
    return app.inject({
      method: 'GET',
      url: path,
      headers: { 'x-api-key': API_KEY },
    });
  }

  async function apiPurchase(eventId: string): Promise<FormResponse> {
    return app.inject({
      method: 'POST',
      url: `/api/partner/events/${eventId}/purchases`,
      headers: {
        'x-api-key': API_KEY,
        'content-type': 'application/json',
      },
      payload: JSON.stringify({
        buyerEmail: 'parceiro.f05@example.com',
        cardNumber: '4000000000000001',
      }),
    });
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

  async function latestTicket(eventId: string): Promise<{
    id: string;
    code: string;
    status: string;
  }> {
    const { rows } = await pool.query<{
      id: string;
      code: string;
      status: string;
    }>(
      `SELECT id, code, status
         FROM tickets
        WHERE event_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      [eventId],
    );
    const ticket = rows[0];
    if (!ticket) {
      throw new Error('Ingresso não encontrado.');
    }
    return ticket;
  }

  async function waitForTicketStatus(
    ticketId: string,
    expected: string,
    timeoutMs = 2_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const { rows } = await pool.query<{ status: string }>(
        'SELECT status FROM tickets WHERE id = $1',
        [ticketId],
      );
      if (rows[0]?.status === expected) {
        return;
      }
      await delay(20);
    }
    const { rows } = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      [ticketId],
    );
    throw new Error(
      `Status ${rows[0]?.status ?? 'ausente'} != ${expected} para ${ticketId}`,
    );
  }

  it('cancela publicado, deixa a página read-only e é irreversível', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F05 E1',
      capacity: '5',
    });
    await publish(organizer, eventId);

    const before = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(before.statusCode).toBe(200);
    expect(before.body).toContain('Cancelar evento');
    expect(before.body).toContain('/cancel');
    expect(before.body).toContain('name="name"');

    const response = await cancel(organizer, eventId);
    expect(response.statusCode).toBe(303);
    expect(String(response.headers.location)).toContain('?cancelled=1');

    const event = await pool.query<{
      status: string;
      cancelled_at: Date | null;
    }>('SELECT status, cancelled_at FROM events WHERE id = $1', [eventId]);
    expect(event.rows[0]?.status).toBe('cancelled');
    expect(event.rows[0]?.cancelled_at).not.toBeNull();
    const cancelledAt = event.rows[0]?.cancelled_at?.toISOString();

    const after = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(after.statusCode).toBe(200);
    expect(after.body).toContain('Evento cancelado');
    expect(after.body).not.toContain('Cancelar evento');
    expect(after.body).not.toContain('name="name"');
    expect(after.body).not.toContain('name="code"');

    const edit = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Tentativa',
        venue: 'Local F05',
        startsAt: '2030-09-01T20:00',
        capacity: '5',
        price: '100.00',
      },
      organizer,
    );
    expect(edit.statusCode).toBe(409);

    const publishAgain = await postForm(
      `/organizer/events/${eventId}/publish`,
      {},
      organizer,
    );
    expect(publishAgain.statusCode).toBe(409);

    const secondCancel = await cancel(organizer, eventId);
    expect(secondCancel.statusCode).toBe(303);

    const eventAfterSecond = await pool.query<{
      status: string;
      cancelled_at: Date | null;
    }>('SELECT status, cancelled_at FROM events WHERE id = $1', [eventId]);
    expect(eventAfterSecond.rows[0]?.status).toBe('cancelled');
    expect(eventAfterSecond.rows[0]?.cancelled_at?.toISOString()).toBe(
      cancelledAt,
    );
  });

  it('não cancela rascunho', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F05 rascunho',
      capacity: '3',
    });

    const page = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(page.body).not.toContain('Cancelar evento');

    const response = await cancel(organizer, eventId);
    expect(response.statusCode).toBe(409);
    expect(response.body).toContain('Evento não publicado');

    const event = await pool.query<{
      status: string;
      cancelled_at: Date | null;
    }>('SELECT status, cancelled_at FROM events WHERE id = $1', [eventId]);
    expect(event.rows[0]).toEqual({ status: 'draft', cancelled_at: null });
  });

  it('transiciona tickets em massa e integra API, vitrine e check-in', async () => {
    expect(app.hasRoute({ method: 'GET', url: '/api/partner/events' })).toBe(true);
    expect(
      app.hasRoute({ method: 'POST', url: '/organizer/events/:id/check-in' }),
    ).toBe(true);
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const pid = await participantId();
    const eventId = await createEvent(organizer, {
      name: 'F05 E3',
      capacity: '10',
    });
    await publish(organizer, eventId);

    await insertTicket({
      eventId,
      code: 'F1000001',
      status: 'confirmed',
      userId: pid,
      priceCents: 10_000,
    });
    const checkedInTicket = await insertTicket({
      eventId,
      code: 'F2000002',
      status: 'confirmed',
      buyerEmail: 'confirmed@example.com',
      priceCents: 15_000,
      checkedInAt: new Date(),
    });
    const pendingTicket = await insertTicket({
      eventId,
      code: 'F3000003',
      status: 'pending',
      userId: pid,
    });
    await insertTicket({
      eventId,
      code: 'F4000004',
      status: 'pending',
      buyerEmail: 'pending@example.com',
    });
    await insertTicket({
      eventId,
      code: 'F5000005',
      status: 'declined',
    });
    await insertTicket({
      eventId,
      code: 'F6000006',
      status: 'cancelled',
    });
    await insertTicket({
      eventId,
      code: 'F7000007',
      status: 'refunded',
    });

    expect((await cancel(organizer, eventId)).statusCode).toBe(303);

    const statuses = await pool.query<{ status: string; count: number }>(
      `SELECT status, count(*)::int AS count
         FROM tickets
        WHERE event_id = $1
        GROUP BY status
        ORDER BY status`,
      [eventId],
    );
    expect(statuses.rows).toEqual([
      { status: 'cancelled', count: 3 },
      { status: 'declined', count: 1 },
      { status: 'refunded', count: 3 },
    ]);

    const count = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(count.rows[0]?.count).toBe(7);

    const checkedIn = await pool.query<{
      status: string;
      checked_in_at: Date | null;
    }>('SELECT status, checked_in_at FROM tickets WHERE id = $1', [
      checkedInTicket,
    ]);
    expect(checkedIn.rows[0]?.status).toBe('refunded');
    expect(checkedIn.rows[0]?.checked_in_at).not.toBeNull();

    const checkinResponse = await checkin(organizer, eventId, 'F2000002');
    expect(checkinResponse.statusCode).toBe(200);
    expect(checkinResponse.body).toContain('Evento cancelado');
    expect(checkinResponse.body).not.toContain('Entrada liberada');

    const panel = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(panelValue(panel.body, 'confirmed')).toBe(0);
    expect(panelValue(panel.body, 'pending')).toBe(0);
    expect(panelValue(panel.body, 'checkins')).toBe(0);
    expect(panelValue(panel.body, 'available')).toBe(0);
    expect(panelValue(panel.body, 'revenue-cents')).toBe(0);
    expect(panelValue(panel.body, 'refunded')).toBe(3);

    const apiList = await apiGet('/api/partner/events');
    expect(
      (JSON.parse(apiList.body) as Array<{ id: string }>).some(
        (event) => event.id === eventId,
      ),
    ).toBe(false);

    const apiBuy = await apiPurchase(eventId);
    expect(apiBuy.statusCode).toBe(404);
    expect(apiBuy.body).toBe('{"error":"event_not_available"}');

    const apiRefunded = await apiGet(
      `/api/partner/tickets/${checkedInTicket}`,
    );
    expect(JSON.parse(apiRefunded.body).status).toBe('refunded');
    const apiCancelled = await apiGet(
      `/api/partner/tickets/${pendingTicket}`,
    );
    expect(JSON.parse(apiCancelled.body).status).toBe('cancelled');

    const home = await getUrl('/');
    expect(home.body).not.toContain(`data-event-id="${eventId}"`);
    expect((await getUrl(`/events/${eventId}`)).statusCode).toBe(404);
    expect((await webPurchase(participant, eventId)).statusCode).toBe(404);

    const snapshotBefore = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE event_id = $1 ORDER BY id',
      [eventId],
    );
    expect((await cancel(organizer, eventId)).statusCode).toBe(303);
    const snapshotAfter = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE event_id = $1 ORDER BY id',
      [eventId],
    );
    expect(snapshotAfter.rows).toEqual(snapshotBefore.rows);
  });

  it('bloqueia callbacks tardios e nunca deixa confirmed após cancelar', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');

    const slowApproveEvent = await createEvent(organizer, {
      name: 'F05 lento 0003',
      capacity: '1',
    });
    await publish(organizer, slowApproveEvent);
    expect(
      (await webPurchase(participant, slowApproveEvent, '4000000000000003'))
        .statusCode,
    ).toBe(303);
    const slowApprove = await latestTicket(slowApproveEvent);
    expect(slowApprove.status).toBe('pending');
    expect((await cancel(organizer, slowApproveEvent)).statusCode).toBe(303);
    await delay(650);
    await expect(
      waitForTicketStatus(slowApprove.id, 'cancelled'),
    ).resolves.toBeUndefined();

    const slowDeclineEvent = await createEvent(organizer, {
      name: 'F05 lento 0004',
      capacity: '1',
    });
    await publish(organizer, slowDeclineEvent);
    expect(
      (await webPurchase(participant, slowDeclineEvent, '4000000000000004'))
        .statusCode,
    ).toBe(303);
    const slowDecline = await latestTicket(slowDeclineEvent);
    expect((await cancel(organizer, slowDeclineEvent)).statusCode).toBe(303);
    await delay(650);
    await expect(
      waitForTicketStatus(slowDecline.id, 'cancelled'),
    ).resolves.toBeUndefined();

    const fastRaceEvent = await createEvent(organizer, {
      name: 'F05 corrida 0001',
      capacity: '1',
    });
    await publish(organizer, fastRaceEvent);
    expect(
      (await webPurchase(participant, fastRaceEvent, '4000000000000001'))
        .statusCode,
    ).toBe(303);
    const fastRace = await latestTicket(fastRaceEvent);
    expect((await cancel(organizer, fastRaceEvent)).statusCode).toBe(303);
    await delay(250);
    const fastStatus = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      [fastRace.id],
    );
    expect(['cancelled', 'refunded']).toContain(fastStatus.rows[0]?.status);
    const confirmed = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM tickets
        WHERE event_id = $1 AND status = 'confirmed'`,
      [fastRaceEvent],
    );
    expect(confirmed.rows[0]?.count).toBe(0);

    const confirmedEvent = await createEvent(organizer, {
      name: 'F05 confirmado antes',
      capacity: '1',
    });
    await publish(organizer, confirmedEvent);
    expect(
      (await webPurchase(participant, confirmedEvent, '4000000000000001'))
        .statusCode,
    ).toBe(303);
    const confirmedTicket = await latestTicket(confirmedEvent);
    await waitForTicketStatus(confirmedTicket.id, 'confirmed');
    expect((await cancel(organizer, confirmedEvent)).statusCode).toBe(303);
    await expect(
      waitForTicketStatus(confirmedTicket.id, 'refunded'),
    ).resolves.toBeUndefined();
  });

  it('serializa compras concorrentes com o cancelamento', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F05 concorrência',
      capacity: '5',
    });
    await publish(organizer, eventId);

    const purchases = Array.from({ length: 30 }, () =>
      webPurchase(participant, eventId, '4000000000000001'),
    );
    await Promise.all([...purchases, cancel(organizer, eventId)]);
    await delay(300);

    const event = await pool.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1',
      [eventId],
    );
    expect(event.rows[0]?.status).toBe('cancelled');

    const statuses = await pool.query<{ status: string; count: number }>(
      `SELECT status, count(*)::int AS count
         FROM tickets
        WHERE event_id = $1
        GROUP BY status`,
      [eventId],
    );
    for (const row of statuses.rows) {
      expect(['cancelled', 'refunded']).toContain(row.status);
    }
    const total = statuses.rows.reduce(
      (sum, row) => sum + row.count,
      0,
    );
    expect(total).toBeLessThanOrEqual(5);
  });

  it('protege o cancelamento por organizador dono e papel', async () => {
    const organizerA = await login('organizador.a@catraca.local');
    const organizerB = await login('organizador.b@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizerA, {
      name: 'F05 privado',
      capacity: '2',
    });
    await publish(organizerA, eventId);

    const bCancel = await cancel(organizerB, eventId);
    expect(bCancel.statusCode).toBe(404);
    expect(bCancel.body).not.toContain('F05 privado');

    const pCancel = await cancel(participant, eventId);
    expect(pCancel.statusCode).toBe(403);

    const visitorCancel = await postForm(
      `/organizer/events/${eventId}/cancel`,
      {},
    );
    expect(visitorCancel.statusCode).toBe(303);
    expect(String(visitorCancel.headers.location)).toContain('/auth/login');

    const eventBefore = await pool.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1',
      [eventId],
    );
    expect(eventBefore.rows[0]?.status).toBe('published');

    expect(
      (await getUrl(`/organizer/events/${eventId}`, organizerA)).statusCode,
    ).toBe(200);
    expect((await cancel(organizerA, eventId)).statusCode).toBe(303);

    const eventAfter = await pool.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1',
      [eventId],
    );
    expect(eventAfter.rows[0]?.status).toBe('cancelled');
  });

  it('cancela evento sem ingressos e zera o painel', async () => {
    expect(app.hasRoute({ method: 'GET', url: '/api/partner/events' })).toBe(true);
    expect(
      app.hasRoute({ method: 'POST', url: '/organizer/events/:id/check-in' }),
    ).toBe(true);
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F05 vazio',
      capacity: '3',
    });
    await publish(organizer, eventId);
    expect((await cancel(organizer, eventId)).statusCode).toBe(303);

    const page = await getUrl(`/organizer/events/${eventId}`, organizer);
    expect(page.statusCode).toBe(200);
    expect(panelValue(page.body, 'confirmed')).toBe(0);
    expect(panelValue(page.body, 'pending')).toBe(0);
    expect(panelValue(page.body, 'checkins')).toBe(0);
    expect(panelValue(page.body, 'available')).toBe(0);
    expect(panelValue(page.body, 'revenue-cents')).toBe(0);
    expect(panelValue(page.body, 'refunded')).toBe(0);
  });
});
