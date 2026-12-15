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

interface FormResponse {
  statusCode: number;
  headers: Record<string, string | string[] | number | undefined>;
  body: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe.skipIf(!runIntegration)('F02 — integração', () => {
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

  async function registerParticipant(
    email: string,
    name = 'Participante F02',
  ): Promise<string> {
    const response = await postForm('/auth/register', {
      name,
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
        name: 'Evento F02',
        venue: 'Local F02',
        startsAt: '2030-06-01T20:00',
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

  async function editEvent(
    cookie: string,
    eventId: string,
    capacity: string,
    price: string,
  ): Promise<FormResponse> {
    return postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Evento F02',
        venue: 'Local F02',
        startsAt: '2030-06-01T20:00',
        capacity,
        price,
      },
      cookie,
    );
  }

  async function purchase(
    cookie: string,
    eventId: string,
    cardNumber = '4000000000000001',
  ): Promise<FormResponse> {
    return postForm(`/events/${eventId}/purchase`, { cardNumber }, cookie);
  }

  async function latestTicket(eventId: string): Promise<{
    id: string;
    code: string;
    status: string;
    price_paid_cents: number;
  }> {
    const { rows } = await pool.query<{
      id: string;
      code: string;
      status: string;
      price_paid_cents: number;
    }>(
      `SELECT id, code, status, price_paid_cents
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

  async function participantId(): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'participante@catraca.local'",
    );
    return rows[0]?.id ?? '';
  }

  it('lista rascunho/publicado na vitrine e exibe o detalhe por papel', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, {
      name: 'F02 E1',
      capacity: '5',
    });

    const homeDraft = await getUrl('/');
    expect(homeDraft.statusCode).toBe(200);
    expect(homeDraft.body).not.toContain(`data-event-id="${eventId}"`);
    expect((await getUrl(`/events/${eventId}`)).statusCode).toBe(404);

    await publish(organizer, eventId);

    const home = await getUrl('/');
    expect(home.body).toContain(`data-event-id="${eventId}"`);
    expect(home.body).toContain('data-available-seats="5"');

    const participant = await login('participante@catraca.local');
    const detailParticipant = await getUrl(`/events/${eventId}`, participant);
    expect(detailParticipant.statusCode).toBe(200);
    expect(detailParticipant.body).toContain('name="cardNumber"');
    expect(detailParticipant.body).toContain('data-available-seats="5"');

    const detailVisitor = await getUrl(`/events/${eventId}`);
    expect(detailVisitor.statusCode).toBe(200);
    expect(detailVisitor.body).toContain('/auth/login');
    expect(detailVisitor.body).not.toContain('name="cardNumber"');

    const detailOrganizer = await getUrl(`/events/${eventId}`, organizer);
    expect(detailOrganizer.statusCode).toBe(200);
    expect(detailOrganizer.body).not.toContain('name="cardNumber"');
    expect(detailOrganizer.body).toContain('/organizer/events');
  });

  it('compra válida nasce pendente, ocupa vaga e confirma em seguida', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);

    const response = await purchase(participant, eventId);
    expect(response.statusCode).toBe(303);
    expect(String(response.headers.location)).toMatch(
      /^\/tickets\?purchased=tkt_[^&]+\&status=pending$/,
    );

    const ticket = await latestTicket(eventId);
    expect(ticket.status).toBe('pending');
    expect(ticket.price_paid_cents).toBe(10_000);
    expect(ticket.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(await availableSeats(eventId)).toBe(4);

    await waitForTicketStatus(ticket.id, 'confirmed');
    expect(await availableSeats(eventId)).toBe(4);

    const ticketsPage = await getUrl('/tickets', participant);
    expect(ticketsPage.statusCode).toBe(200);
    expect(ticketsPage.body).toContain(ticket.code);
    expect(ticketsPage.body).toContain('data-ticket-code');
    expect(ticketsPage.body).toContain('confirmado');
  });

  it('rejeita cartão inválido antes de criar ingresso', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);

    const before = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );

    const response = await purchase(participant, eventId, '123');
    expect(response.statusCode).toBe(422);
    expect(response.body).toContain('Número do cartão deve ter 16 dígitos');

    const after = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
    expect(await availableSeats(eventId)).toBe(5);

    const cardColumns = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM information_schema.columns
        WHERE table_name = 'tickets' AND column_name ILIKE '%card%'`,
    );
    expect(cardColumns.rows[0]?.count).toBe(0);
  });

  it('processa gateway rápido: recusa 0002 e final desconhecido', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '3' });
    await publish(organizer, eventId);

    expect(
      (await purchase(participant, eventId, '4000000000000002')).statusCode,
    ).toBe(303);
    const declined = await latestTicket(eventId);
    await waitForTicketStatus(declined.id, 'declined');
    expect(await availableSeats(eventId)).toBe(3);

    expect(
      (await purchase(participant, eventId, '4000000000009999')).statusCode,
    ).toBe(303);
    const unknown = await latestTicket(eventId);
    await waitForTicketStatus(unknown.id, 'declined');
    expect(await availableSeats(eventId)).toBe(3);
  });

  it('processa gateway lento: 0003 e 0004 ficam pendentes e depois transicionam', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');

    const slowApproveEvent = await createEvent(organizer, {
      name: 'F02 lento aprovado',
      capacity: '1',
    });
    await publish(organizer, slowApproveEvent);
    expect(
      (await purchase(participant, slowApproveEvent, '4000000000000003'))
        .statusCode,
    ).toBe(303);
    const approveTicket = await latestTicket(slowApproveEvent);
    expect(approveTicket.status).toBe('pending');
    expect(await availableSeats(slowApproveEvent)).toBe(0);
    await delay(100);
    expect(
      (
        await pool.query<{ status: string }>(
          'SELECT status FROM tickets WHERE id = $1',
          [approveTicket.id],
        )
      ).rows[0]?.status,
    ).toBe('pending');
    await waitForTicketStatus(approveTicket.id, 'confirmed');

    const slowDeclineEvent = await createEvent(organizer, {
      name: 'F02 lento recusado',
      capacity: '1',
    });
    await publish(organizer, slowDeclineEvent);
    expect(
      (await purchase(participant, slowDeclineEvent, '4000000000000004'))
        .statusCode,
    ).toBe(303);
    const declineTicket = await latestTicket(slowDeclineEvent);
    expect(declineTicket.status).toBe('pending');
    expect(await availableSeats(slowDeclineEvent)).toBe(0);
    await waitForTicketStatus(declineTicket.id, 'declined');
    expect(await availableSeats(slowDeclineEvent)).toBe(1);
  });

  it('pendente bloqueia a última vaga e a recusa libera', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '1' });
    await publish(organizer, eventId);

    expect(
      (await purchase(participant, eventId, '4000000000000002')).statusCode,
    ).toBe(303);
    const first = await latestTicket(eventId);
    expect(await availableSeats(eventId)).toBe(0);

    const second = await purchase(participant, eventId, '4000000000000001');
    expect(second.statusCode).toBe(409);
    expect(second.body).toContain('Ingressos esgotados');

    await waitForTicketStatus(first.id, 'declined');
    expect(await availableSeats(eventId)).toBe(1);

    expect(
      (await purchase(participant, eventId, '4000000000000001')).statusCode,
    ).toBe(303);
    const confirmed = await latestTicket(eventId);
    await waitForTicketStatus(confirmed.id, 'confirmed');
  });

  it('30 compras simultâneas em 5 vagas: 5 aceites e 25 recusas em duas rodadas', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');

    for (const round of [1, 2]) {
      const eventId = await createEvent(organizer, {
        name: `F02 rajada ${round}`,
        capacity: '5',
      });
      await publish(organizer, eventId);

      const responses = await Promise.all(
        Array.from({ length: 30 }, () =>
          purchase(participant, eventId, '4000000000000001'),
        ),
      );
      const statuses = responses.map((response) => response.statusCode);
      expect(statuses.filter((status) => status === 303)).toHaveLength(5);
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

  it('isola “Meus ingressos” por participante e não vaza ingresso de parceiro', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const participant2 = await registerParticipant('f02.p2@example.com');
    const eventId = await createEvent(organizer, { capacity: '3' });
    await publish(organizer, eventId);

    expect(
      (await purchase(participant, eventId, '4000000000000001')).statusCode,
    ).toBe(303);
    const first = await latestTicket(eventId);
    await waitForTicketStatus(first.id, 'confirmed');

    expect(
      (await purchase(participant2, eventId, '4000000000000001')).statusCode,
    ).toBe(303);
    const second = await latestTicket(eventId);
    await waitForTicketStatus(second.id, 'confirmed');

    const firstPage = await getUrl('/tickets', participant);
    const secondPage = await getUrl('/tickets', participant2);
    expect(firstPage.body).toContain(first.code);
    expect(firstPage.body).not.toContain(second.code);
    expect(secondPage.body).toContain(second.code);
    expect(secondPage.body).not.toContain(first.code);

    await pool.query(
      `INSERT INTO tickets
         (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
       VALUES ('tkt_partner_f02', $1, null, 'partner@example.com',
               'PARTNER1', 'pending', 10000)`,
      [eventId],
    );

    const firstAfterPartner = await getUrl('/tickets', participant);
    expect(firstAfterPartner.body).not.toContain('PARTNER1');
    expect(await availableSeats(eventId)).toBe(0);
  });

  it('congela o preço pago em cada compra', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '2' });
    await publish(organizer, eventId);

    expect((await purchase(participant, eventId)).statusCode).toBe(303);
    const first = await latestTicket(eventId);
    await waitForTicketStatus(first.id, 'confirmed');
    expect(first.price_paid_cents).toBe(10_000);

    const edit = await editEvent(organizer, eventId, '2', '150.00');
    expect(edit.statusCode).toBe(303);

    expect((await purchase(participant, eventId)).statusCode).toBe(303);
    const second = await latestTicket(eventId);
    expect(second.id).not.toBe(first.id);
    expect(second.price_paid_cents).toBe(15_000);

    const prices = await pool.query<{ price_paid_cents: number }>(
      'SELECT price_paid_cents FROM tickets WHERE event_id = $1 ORDER BY price_paid_cents',
      [eventId],
    );
    expect(prices.rows.map((row) => row.price_paid_cents)).toEqual([
      10_000, 15_000,
    ]);
  });

  it('não vende rascunho nem evento cancelado por fixture', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '3' });

    const draftHome = await getUrl('/');
    expect(draftHome.body).not.toContain(`data-event-id="${eventId}"`);
    expect((await getUrl(`/events/${eventId}`)).statusCode).toBe(404);
    expect((await purchase(participant, eventId)).statusCode).toBe(404);

    await publish(organizer, eventId);
    await pool.query(
      "UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1",
      [eventId],
    );

    const cancelledHome = await getUrl('/');
    expect(cancelledHome.body).not.toContain(`data-event-id="${eventId}"`);
    expect((await getUrl(`/events/${eventId}`)).statusCode).toBe(404);
    expect((await purchase(participant, eventId)).statusCode).toBe(404);

    const tickets = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(tickets.rows[0]?.count).toBe(0);
    expect(await availableSeats(eventId)).toBe(0);
  });

  it('exibe esgotado na vitrine e responde 409 na compra', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '1' });
    await publish(organizer, eventId);

    expect((await purchase(participant, eventId)).statusCode).toBe(303);
    const ticket = await latestTicket(eventId);
    await waitForTicketStatus(ticket.id, 'confirmed');

    const detail = await getUrl(`/events/${eventId}`, participant);
    expect(detail.body).toContain('Ingressos esgotados');
    expect(detail.body).toContain('data-available-seats="0"');

    const soldOut = await purchase(participant, eventId);
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.body).toContain('Ingressos esgotados');

    const ticketCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(ticketCount.rows[0]?.count).toBe(1);
  });

  it('callback tardio não sobrescreve ingresso cancelado', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '1' });
    await publish(organizer, eventId);

    expect(
      (await purchase(participant, eventId, '4000000000000004')).statusCode,
    ).toBe(303);
    const ticket = await latestTicket(eventId);
    await pool.query(
      "UPDATE tickets SET status = 'cancelled' WHERE id = $1",
      [ticket.id],
    );
    await delay(600);

    const status = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      [ticket.id],
    );
    expect(status.rows[0]?.status).toBe('cancelled');
  });

  it('exibe os cinco rótulos e o status de máquina em “Meus ingressos”', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const userId = await participantId();
    const eventId = await createEvent(organizer, { capacity: '10' });
    await publish(organizer, eventId);

    const fixtures = [
      ['PEND0001', 'pending'],
      ['CONF0001', 'confirmed'],
      ['DECL0001', 'declined'],
      ['CANC0001', 'cancelled'],
      ['REFU0001', 'refunded'],
    ] as const;

    for (const [code, status] of fixtures) {
      await pool.query(
        `INSERT INTO tickets
           (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
         VALUES ($1, $2, $3, null, $4, $5, 5000)`,
        [`tkt_${code}`, eventId, userId, code, status],
      );
    }

    const response = await getUrl('/tickets', participant);
    expect(response.statusCode).toBe(200);
    for (const label of [
      'pendente',
      'confirmado',
      'recusado',
      'cancelado',
      'estornado',
    ]) {
      expect(response.body).toContain(label);
    }
    expect(response.body).toContain('data-ticket-status="pending"');
  });

  it('protege compra e “Meus ingressos” por papel', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '2' });
    await publish(organizer, eventId);

    const visitorPurchase = await purchase('', eventId);
    expect(visitorPurchase.statusCode).toBe(303);
    expect(String(visitorPurchase.headers.location)).toContain(
      '/auth/login?next=%2Fevents%2F',
    );

    const organizerPurchase = await purchase(organizer, eventId);
    expect(organizerPurchase.statusCode).toBe(403);

    const organizerTickets = await getUrl('/tickets', organizer);
    expect(organizerTickets.statusCode).toBe(403);

    const visitorTickets = await getUrl('/tickets');
    expect(visitorTickets.statusCode).toBe(303);
    expect(String(visitorTickets.headers.location)).toContain(
      '/auth/login?next=%2Ftickets',
    );
  });

  it('compartilha a ocupação com o piso de lotação da F01 (XF-01)', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const participant = await login('participante@catraca.local');
    const eventId = await createEvent(organizer, { capacity: '2' });
    await publish(organizer, eventId);

    expect(
      (await purchase(participant, eventId, '4000000000000001')).statusCode,
    ).toBe(303);
    expect(
      (await purchase(participant, eventId, '4000000000000001')).statusCode,
    ).toBe(303);
    await waitForConfirmedCount(eventId, 2);

    const reduce = await editEvent(organizer, eventId, '1', '100.00');
    expect(reduce.statusCode).toBe(422);
    expect(reduce.body).toContain(
      'Lotação não pode ser menor que as vagas ocupadas',
    );

    const increase = await editEvent(organizer, eventId, '3', '100.00');
    expect(increase.statusCode).toBe(303);

    const event = await pool.query<{ capacity: number }>(
      'SELECT capacity FROM events WHERE id = $1',
      [eventId],
    );
    expect(event.rows[0]?.capacity).toBe(3);
  });

  it('conta apenas pending e confirmed na disponibilidade', async () => {
    const organizer = await login('organizador.a@catraca.local');
    const userId = await participantId();
    const eventId = await createEvent(organizer, { capacity: '5' });
    await publish(organizer, eventId);

    const fixtures = [
      ['PEND0001', 'pending'],
      ['CONF0001', 'confirmed'],
      ['DECL0001', 'declined'],
      ['CANC0001', 'cancelled'],
      ['REFU0001', 'refunded'],
    ] as const;

    for (const [code, status] of fixtures) {
      await pool.query(
        `INSERT INTO tickets
           (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
         VALUES ($1, $2, $3, null, $4, $5, 5000)`,
        [`tkt_${code}`, eventId, userId, code, status],
      );
    }

    expect(await availableSeats(eventId)).toBe(3);
  });
});
