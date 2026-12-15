import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createPool } from '../src/db';
import { runMigrations } from '../src/migrations';
import { seedDatabase } from '../src/seed';
import { buildServer } from '../src/app';
import { loadConfig } from '../src/config';
import { getAvailability } from '../src/services/availability';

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

describe.skipIf(!runIntegration)('F03 — integração', () => {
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
      GATEWAY_DELAY_SCALE:
        process.env.TEST_GATEWAY_DELAY_SCALE ?? '0.01',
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
        name: 'Evento F03',
        venue: 'Local F03',
        startsAt: '2030-07-01T20:00',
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

  async function webPurchase(
    cookie: string,
    eventId: string,
    cardNumber = '4000000000000001',
  ): Promise<FormResponse> {
    return postForm(`/events/${eventId}/purchase`, { cardNumber }, cookie);
  }

  async function apiGet(
    path: string,
    key: string | null = API_KEY,
  ): Promise<FormResponse> {
    const headers: Record<string, string> = {};
    if (key !== null) {
      headers['x-api-key'] = key;
    }
    return app.inject({ method: 'GET', url: path, headers });
  }

  async function apiPostRaw(
    path: string,
    payload: string | undefined,
    key: string | null = API_KEY,
    contentType: string | null = 'application/json',
  ): Promise<FormResponse> {
    const headers: Record<string, string> = {};
    if (key !== null) {
      headers['x-api-key'] = key;
    }
    if (contentType !== null) {
      headers['content-type'] = contentType;
    }
    return app.inject({ method: 'POST', url: path, headers, payload });
  }

  async function apiPurchase(
    eventId: string,
    body: unknown,
    key: string | null = API_KEY,
  ): Promise<FormResponse> {
    return apiPostRaw(
      `/api/partner/events/${eventId}/purchases`,
      JSON.stringify(body),
      key,
    );
  }

  function json(response: FormResponse): Record<string, unknown> {
    return JSON.parse(response.body) as Record<string, unknown>;
  }

  function jsonArray(response: FormResponse): Array<Record<string, unknown>> {
    return JSON.parse(response.body) as Array<Record<string, unknown>>;
  }

  function contentType(response: FormResponse): string {
    return String(response.headers['content-type'] ?? '');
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

  async function waitForConfirmedCount(
    eventId: string,
    expected: number,
    timeoutMs = 3_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const { rows } = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM tickets
          WHERE event_id = $1 AND status = 'confirmed'`,
        [eventId],
      );
      if ((rows[0]?.count ?? 0) === expected) {
        return;
      }
      await delay(20);
    }
    throw new Error(`Evento ${eventId} não chegou a ${expected} confirmados.`);
  }

  async function availableSeats(eventId: string): Promise<number> {
    const availability = await getAvailability(pool, eventId);
    return availability?.availableSeats ?? 0;
  }

  it('responde 401 em todas as rotas antes de validar o corpo', async () => {
    for (const response of [
      await apiGet('/api/partner/events', null),
      await apiGet('/api/partner/events', 'chave-errada'),
      await apiPostRaw(
        '/api/partner/events/evt_inexistente/purchases',
        '{"x":1}',
        null,
      ),
      await apiGet('/api/partner/tickets/tkt_inexistente', null),
    ]) {
      expect(response.statusCode).toBe(401);
      expect(contentType(response)).toMatch(/^application\/json/);
      expect(response.body).toBe('{"error":"unauthorized"}');
    }

    const noKeyMalformed = await apiPostRaw(
      '/api/partner/events/evt_inexistente/purchases',
      '{"buyerEmail":',
      null,
    );
    expect(noKeyMalformed.statusCode).toBe(401);
    expect(noKeyMalformed.body).toBe('{"error":"unauthorized"}');
  });

  it('lista apenas publicados com os cinco campos e disponibilidade da F02', async () => {
    const organizer = await login('organizador.a@catraca.local');

    const empty = await apiGet('/api/partner/events');
    expect(empty.statusCode).toBe(200);
    expect(jsonArray(empty)).toEqual([]);

    const draftId = await createEvent(organizer, { name: 'F03 rascunho' });
    const draftList = await apiGet('/api/partner/events');
    expect(
      jsonArray(draftList).some((event) => event.id === draftId),
    ).toBe(false);

    await publish(organizer, draftId);
    const publishedList = await apiGet('/api/partner/events');
    const entry = jsonArray(publishedList).find(
      (event) => event.id === draftId,
    );
    expect(entry).toBeDefined();
    expect(Object.keys(entry ?? {}).sort()).toEqual([
      'availableSeats',
      'id',
      'name',
      'priceCents',
      'startsAt',
    ]);
    expect(entry?.priceCents).toBe(10_000);
    expect(entry?.availableSeats).toBe(5);
    expect(typeof entry?.priceCents).toBe('number');
    expect(typeof entry?.availableSeats).toBe('number');
    expect(Number.isNaN(Date.parse(String(entry?.startsAt)))).toBe(false);

    const soldOutId = await createEvent(organizer, {
      name: 'F03 esgotado',
      capacity: '1',
    });
    await publish(organizer, soldOutId);
    await pool.query(
      `INSERT INTO tickets
         (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
       VALUES ('tkt_f03_sold', $1, null, 'sold@example.com',
               'SOLDOUT1', 'pending', 10000)`,
      [soldOutId],
    );

    const soldList = await apiGet('/api/partner/events');
    const soldEntry = jsonArray(soldList).find(
      (event) => event.id === soldOutId,
    );
    expect(soldEntry?.availableSeats).toBe(0);

    const cancelledId = await createEvent(organizer, {
      name: 'F03 cancelado',
    });
    await publish(organizer, cancelledId);
    await pool.query(
      "UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1",
      [cancelledId],
    );

    const finalList = await apiGet('/api/partner/events');
    expect(
      jsonArray(finalList).some((event) => event.id === cancelledId),
    ).toBe(false);
    expect(contentType(finalList)).toMatch(/^application\/json/);
  });

  it('compra pela API nasce pending, sem conta, e é consultável', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);

    const response = await apiPurchase(eventId, {
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
    });
    expect(response.statusCode).toBe(202);
    expect(contentType(response)).toMatch(/^application\/json/);

    const body = json(response);
    expect(Object.keys(body).sort()).toEqual(['code', 'status', 'ticketId']);
    expect(body.status).toBe('pending');
    expect(String(body.ticketId)).toMatch(/^tkt_/);
    expect(String(body.code)).toMatch(/^[A-Z0-9]{8}$/);

    const row = await pool.query<{
      status: string;
      user_id: string | null;
      buyer_email: string | null;
      price_paid_cents: number;
    }>(
      'SELECT status, user_id, buyer_email, price_paid_cents FROM tickets WHERE id = $1',
      [body.ticketId],
    );
    expect(row.rows[0]?.user_id).toBeNull();
    expect(row.rows[0]?.buyer_email).toBe('ana@example.com');
    expect(row.rows[0]?.price_paid_cents).toBe(10_000);
    expect(['pending', 'confirmed']).toContain(row.rows[0]?.status);

    const users = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM users WHERE email = 'ana@example.com'",
    );
    expect(users.rows[0]?.count).toBe(0);

    const ticketResponse = await apiGet(
      `/api/partner/tickets/${String(body.ticketId)}`,
    );
    expect(ticketResponse.statusCode).toBe(200);
    const ticket = json(ticketResponse);
    expect(Object.keys(ticket).sort()).toEqual([
      'checkedIn',
      'code',
      'eventId',
      'status',
      'ticketId',
    ]);
    expect(ticket.eventId).toBe(eventId);
    expect(ticket.code).toBe(body.code);
    expect(ticket.checkedIn).toBe(false);

    await waitForTicketStatus(String(body.ticketId), 'confirmed');
    const confirmed = await apiGet(
      `/api/partner/tickets/${String(body.ticketId)}`,
    );
    expect(json(confirmed).status).toBe('confirmed');
    expect(await availableSeats(eventId)).toBe(4);
  });

  it('rejeita todos os corpos inválidos com 422 e não cria ingresso', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);
    const path = `/api/partner/events/${eventId}/purchases`;

    const invalidPayloads: Array<[string | undefined, string | null]> = [
      [JSON.stringify({}), 'application/json'],
      [
        JSON.stringify({ buyerEmail: '', cardNumber: '4000000000000001' }),
        'application/json',
      ],
      [
        JSON.stringify({
          buyerEmail: 'email-invalido',
          cardNumber: '4000000000000001',
        }),
        'application/json',
      ],
      [
        JSON.stringify({
          buyerEmail: 'ana@example.com',
          cardNumber: '123',
        }),
        'application/json',
      ],
      [
        JSON.stringify({
          buyerEmail: 'ana@example.com',
          cardNumber: '400000000000000',
        }),
        'application/json',
      ],
      [
        JSON.stringify({
          buyerEmail: 'ana@example.com',
          cardNumber: '40000000000000011',
        }),
        'application/json',
      ],
      [
        JSON.stringify({
          buyerEmail: 123,
          cardNumber: '4000000000000001',
        }),
        'application/json',
      ],
      ['null', 'application/json'],
      ['[]', 'application/json'],
      ['{"buyerEmail":"ana@example.com"', 'application/json'],
      [undefined, 'application/json'],
      ['texto', 'text/plain'],
      [
        'buyerEmail=ana@example.com&cardNumber=4000000000000001',
        'application/x-www-form-urlencoded',
      ],
    ];

    for (const [payload, contentTypeValue] of invalidPayloads) {
      const response = await apiPostRaw(
        path,
        payload,
        API_KEY,
        contentTypeValue,
      );
      expect(response.statusCode).toBe(422);
      expect(response.body).toBe('{"error":"invalid_request"}');
    }

    const count = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(count.rows[0]?.count).toBe(0);

    const extras = await apiPurchase(eventId, {
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
      extra: 'ignorado',
    });
    expect(extras.statusCode).toBe(202);
  });

  it('respeita a ordem 401 → 422 → 404 → 409', async () => {
    const organizer = await login('organizador.a@catraca.local');

    const noKey = await apiPostRaw(
      '/api/partner/events/evt_inexistente/purchases',
      '{"x":1}',
      null,
    );
    expect(noKey.statusCode).toBe(401);

    const invalidBeforeMissing = await apiPurchase(
      'evt_inexistente_f03',
      { buyerEmail: '', cardNumber: '4000000000000001' },
    );
    expect(invalidBeforeMissing.statusCode).toBe(422);

    const draftId = await createEvent(organizer, {
      name: 'F03 draft precedence',
      capacity: '1',
    });
    const draft = await apiPurchase(draftId, {
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
    });
    expect(draft.statusCode).toBe(404);
    expect(draft.body).toBe('{"error":"event_not_available"}');

    const missing = await apiPurchase('evt_inexistente_f03', {
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toBe('{"error":"event_not_available"}');

    const fullId = await createEvent(organizer, {
      name: 'F03 full precedence',
      capacity: '1',
    });
    await publish(organizer, fullId);
    await pool.query(
      `INSERT INTO tickets
         (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
       VALUES ('tkt_f03_full', $1, null, 'full@example.com',
               'FULL0001', 'pending', 10000)`,
      [fullId],
    );

    const soldOut = await apiPurchase(fullId, {
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
    });
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.body).toBe('{"error":"sold_out"}');

    const count = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [draftId],
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it('processa gateway rápido e lento pela API', async () => {
    const organizer = await login('organizador.a@catraca.local');

    const fastId = await createEvent(organizer, {
      name: 'F03 gateway rápido',
      capacity: '1',
    });
    await publish(organizer, fastId);
    const fast = await apiPurchase(fastId, {
      buyerEmail: 'fast@example.com',
      cardNumber: '4000000000000001',
    });
    expect(fast.statusCode).toBe(202);
    const fastTicket = await latestTicket(fastId);
    expect(fastTicket.status).toBe('pending');
    await waitForTicketStatus(fastTicket.id, 'confirmed');

    const declinedId = await createEvent(organizer, {
      name: 'F03 gateway recusa',
      capacity: '1',
    });
    await publish(organizer, declinedId);
    const declined = await apiPurchase(declinedId, {
      buyerEmail: 'declined@example.com',
      cardNumber: '4000000000000002',
    });
    expect(declined.statusCode).toBe(202);
    const declinedTicket = await latestTicket(declinedId);
    await waitForTicketStatus(declinedTicket.id, 'declined');
    expect(await availableSeats(declinedId)).toBe(1);

    const slowApproveId = await createEvent(organizer, {
      name: 'F03 gateway lento aprova',
      capacity: '1',
    });
    await publish(organizer, slowApproveId);
    const slowApprove = await apiPurchase(slowApproveId, {
      buyerEmail: 'slow@example.com',
      cardNumber: '4000000000000003',
    });
    expect(slowApprove.statusCode).toBe(202);
    const slowApproveTicket = await latestTicket(slowApproveId);
    await delay(100);
    const stillPending = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      [slowApproveTicket.id],
    );
    expect(stillPending.rows[0]?.status).toBe('pending');
    await waitForTicketStatus(slowApproveTicket.id, 'confirmed');

    const slowDeclineId = await createEvent(organizer, {
      name: 'F03 gateway lento recusa',
      capacity: '1',
    });
    await publish(organizer, slowDeclineId);
    const slowDecline = await apiPurchase(slowDeclineId, {
      buyerEmail: 'slow-decline@example.com',
      cardNumber: '4000000000000004',
    });
    expect(slowDecline.statusCode).toBe(202);
    const slowDeclineTicket = await latestTicket(slowDeclineId);
    await waitForTicketStatus(slowDeclineTicket.id, 'declined');
    expect(await availableSeats(slowDeclineId)).toBe(1);
  });

  it('consulta ingresso da vitrine e reflete checkedIn', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '2' });
    await publish(organizer, eventId);

    expect((await webPurchase(participant, eventId)).statusCode).toBe(303);
    const ticket = await latestTicket(eventId);
    await waitForTicketStatus(ticket.id, 'confirmed');

    const response = await apiGet(`/api/partner/tickets/${ticket.id}`);
    expect(response.statusCode).toBe(200);
    expect(json(response).checkedIn).toBe(false);
    expect(json(response).status).toBe('confirmed');

    await pool.query(
      'UPDATE tickets SET checked_in_at = now() WHERE id = $1',
      [ticket.id],
    );

    const checked = await apiGet(`/api/partner/tickets/${ticket.id}`);
    expect(json(checked).checkedIn).toBe(true);
    expect(json(checked).status).toBe('confirmed');
  });

  it('não cria conta nem exibe ingresso de parceiro em “Meus ingressos”', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '2' });
    await publish(organizer, eventId);

    const response = await apiPurchase(eventId, {
      buyerEmail: 'parceiro@example.com',
      cardNumber: '4000000000000001',
    });
    expect(response.statusCode).toBe(202);
    const body = json(response);
    const code = String(body.code);

    const mine = await getUrl('/tickets', participant);
    expect(mine.body).not.toContain(code);

    const list = await apiGet('/api/partner/events');
    const entry = jsonArray(list).find((event) => event.id === eventId);
    expect(entry?.availableSeats).toBe(1);
  });

  it('reflete cancelamento por fixture e fecha a compra na API', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '2' });
    await publish(organizer, eventId);

    const purchase = await apiPurchase(eventId, {
      buyerEmail: 'cancel@example.com',
      cardNumber: '4000000000000001',
    });
    expect(purchase.statusCode).toBe(202);
    const ticketId = String(json(purchase).ticketId);
    await waitForTicketStatus(ticketId, 'confirmed');

    await pool.query(
      "UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1",
      [eventId],
    );
    await pool.query(
      "UPDATE tickets SET status = 'refunded' WHERE id = $1",
      [ticketId],
    );

    const list = await apiGet('/api/partner/events');
    expect(jsonArray(list).some((event) => event.id === eventId)).toBe(false);

    const blocked = await apiPurchase(eventId, {
      buyerEmail: 'x@example.com',
      cardNumber: '4000000000000001',
    });
    expect(blocked.statusCode).toBe(404);
    expect(blocked.body).toBe('{"error":"event_not_available"}');

    const ticket = await apiGet(`/api/partner/tickets/${ticketId}`);
    expect(ticket.statusCode).toBe(200);
    expect(json(ticket).status).toBe('refunded');

    await pool.query(
      "UPDATE tickets SET status = 'cancelled' WHERE id = $1",
      [ticketId],
    );
    const cancelled = await apiGet(`/api/partner/tickets/${ticketId}`);
    expect(json(cancelled).status).toBe('cancelled');
  });

  it('suporta 30 compras simultâneas em 5 vagas em duas rodadas', async () => {
    const organizer = await login('organizador.a@catraca.local');

    for (const round of [1, 2]) {
      const eventId = await createEvent(organizer, {
        name: `F03 rajada ${round}`,
        capacity: '5',
      });
      await publish(organizer, eventId);

      const responses = await Promise.all(
        Array.from({ length: 30 }, (_, index) =>
          apiPurchase(eventId, {
            buyerEmail: `carga-${round}-${index}@example.com`,
            cardNumber: '4000000000000001',
          }),
        ),
      );

      const statuses = responses.map((response) => response.statusCode);
      expect(statuses.filter((status) => status === 202)).toHaveLength(5);
      expect(statuses.filter((status) => status === 409)).toHaveLength(25);

      const ticketCount = await pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
        [eventId],
      );
      expect(ticketCount.rows[0]?.count).toBe(5);

      await waitForConfirmedCount(eventId, 5);
      expect(await availableSeats(eventId)).toBe(0);
    }
  });

  it('responde JSON em rota desconhecida e documenta a chave da seed', async () => {
    const response = await apiGet('/api/partner/rota-inexistente');
    expect(response.statusCode).toBe(404);
    expect(contentType(response)).toMatch(/^application\/json/);
    expect(response.body).toBe('{"error":"not_found"}');

    const key = await pool.query<{ label: string; length: number }>(
      `SELECT label, length(key_hash)::int AS length
         FROM partner_api_keys
        WHERE label = 'seed'`,
    );
    expect(key.rows[0]).toEqual({ label: 'seed', length: 64 });
  });
});
