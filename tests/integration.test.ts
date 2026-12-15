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

describe.skipIf(!runIntegration)('F01 — integração', () => {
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
    const values = (Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [])
      .filter((value): value is string => typeof value === 'string');
    const session = values.find((value) =>
      value.startsWith('catraca_session='),
    );
    if (!session) {
      throw new Error(`Cookie de sessão ausente (status ${response.statusCode})`);
    }
    return session.split(';')[0] ?? '';
  }

  async function login(
    email: string,
    password = 'catraca123',
  ): Promise<string> {
    const response = await postForm('/auth/login', { email, password });
    expect(response.statusCode).toBe(303);
    return sessionCookie(response);
  }

  async function organizerACookie(): Promise<string> {
    return login('organizador.a@catraca.local');
  }

  async function createEvent(
    cookie: string,
    overrides: Partial<Record<string, string>> = {},
  ): Promise<string> {
    const response = await postForm(
      '/organizer/events',
      {
        name: 'Evento de teste',
        venue: 'Teatro de teste',
        startsAt: '2030-01-15T21:00',
        capacity: '2',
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

  async function insertTicket(
    eventId: string,
    code: string,
    status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded',
    pricePaidCents = 10_000,
  ): Promise<string> {
    const ticketId = `tkt_${code}`;
    await pool.query(
      `INSERT INTO tickets
         (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
       VALUES ($1, $2, null, $3, $4, $5, $6)`,
      [ticketId, eventId, `${code.toLowerCase()}@example.com`, code, status, pricePaidCents],
    );
    return ticketId;
  }

  it('sobe o schema, migrations idempotentes e healthchecks', async () => {
    const tables = await pool.query<{ table_name: string }>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name`,
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'events',
      'partner_api_keys',
      'schema_migrations',
      'sessions',
      'tickets',
      'users',
    ]);

    const eventColumns = await pool.query<{ column_name: string }>(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_name = 'events'
        ORDER BY ordinal_position`,
    );
    expect(eventColumns.rows.map((row) => row.column_name)).toEqual([
      'id',
      'organizer_id',
      'name',
      'starts_at',
      'venue',
      'capacity',
      'price_cents',
      'status',
      'cancelled_at',
      'created_at',
      'updated_at',
    ]);

    const ticketColumns = await pool.query<{ column_name: string }>(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_name = 'tickets'
        ORDER BY ordinal_position`,
    );
    expect(ticketColumns.rows.map((row) => row.column_name)).toEqual([
      'id',
      'event_id',
      'user_id',
      'buyer_email',
      'code',
      'status',
      'price_paid_cents',
      'checked_in_at',
      'created_at',
      'updated_at',
    ]);

    const before = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM schema_migrations',
    );
    const rerun = await runMigrations(
      pool,
      path.join(process.cwd(), 'migrations'),
    );
    expect(rerun.applied).toEqual([]);
    const after = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM schema_migrations',
    );
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);

    const health = await getUrl('/health');
    expect(health.statusCode).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ status: 'ok' });

    const ready = await getUrl('/health/ready');
    expect(ready.statusCode).toBe(200);
    expect(JSON.parse(ready.body)).toEqual({ status: 'ready' });

    const missing = await getUrl('/rota-inexistente');
    expect(missing.statusCode).toBe(404);
    expect(missing.body).not.toContain('Error');
  });

  it('aplica constraints de domínio no banco', async () => {
    const organizer = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'organizador.a@catraca.local'",
    );
    const organizerId = organizer.rows[0]?.id ?? '';

    await expect(
      pool.query(
        `INSERT INTO events
           (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
         VALUES ('evt_bad_cap', $1, 'bad', now() + interval '1 day', 'x', 0, 100, 'draft')`,
        [organizerId],
      ),
    ).rejects.toThrow();

    await expect(
      pool.query(
        `INSERT INTO events
           (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
         VALUES ('evt_bad_status', $1, 'bad', now() + interval '1 day', 'x', 1, 100, 'bogus')`,
        [organizerId],
      ),
    ).rejects.toThrow();

    await pool.query(
      `INSERT INTO events
         (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
       VALUES ('evt_dup_code', $1, 'ok', now() + interval '1 day', 'x', 1, 100, 'draft')`,
      [organizerId],
    );

    await pool.query(
      `INSERT INTO tickets
         (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
       VALUES ('tkt_dup_1', 'evt_dup_code', null, 'dup1@example.com', 'DUPCODE', 'pending', 100)`,
    );

    await expect(
      pool.query(
        `INSERT INTO tickets
           (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
         VALUES ('tkt_dup_2', 'evt_dup_code', null, 'dup2@example.com', 'DUPCODE', 'pending', 100)`,
      ),
    ).rejects.toThrow();
  });

  it('executa a seed de forma idempotente com as credenciais canônicas', async () => {
    await seedDatabase(pool, 'catraca-partner-key');
    await seedDatabase(pool, 'catraca-partner-key');

    const users = await pool.query<{ email: string; role: string }>(
      `SELECT email, role
         FROM users
        WHERE email IN (
          'organizador.a@catraca.local',
          'organizador.b@catraca.local',
          'participante@catraca.local'
        )
        ORDER BY email`,
    );
    expect(users.rows).toEqual([
      { email: 'organizador.a@catraca.local', role: 'organizer' },
      { email: 'organizador.b@catraca.local', role: 'organizer' },
      { email: 'participante@catraca.local', role: 'participant' },
    ]);

    const keys = await pool.query<{ label: string; key_hash: string }>(
      "SELECT label, key_hash FROM partner_api_keys WHERE label = 'seed'",
    );
    expect(keys.rows).toHaveLength(1);
    expect(keys.rows[0]?.key_hash).toHaveLength(64);

    const password = await pool.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE email = 'organizador.a@catraca.local'",
    );
    expect(password.rows[0]?.password_hash.startsWith('scrypt$')).toBe(true);
    expect(password.rows[0]?.password_hash).not.toBe('catraca123');

    await expect(login('organizador.a@catraca.local')).resolves.toContain(
      'catraca_session=',
    );
  });

  it('cadastra, autentica, faz logout e detecta duplicidade', async () => {
    const email = 'participante.f01@example.com';
    const registration = await postForm('/auth/register', {
      name: 'Participante F01',
      email,
      password: 'catraca123',
    });
    expect(registration.statusCode).toBe(303);
    const cookie = sessionCookie(registration);

    const user = await pool.query<{
      id: string;
      password_hash: string;
      role: string;
    }>('SELECT id, password_hash, role FROM users WHERE email = $1', [email]);
    expect(user.rows[0]?.role).toBe('participant');
    expect(user.rows[0]?.password_hash.startsWith('scrypt$')).toBe(true);
    expect(user.rows[0]?.password_hash).not.toBe('catraca123');

    const sessions = await pool.query<{ token_hash: string }>(
      'SELECT token_hash FROM sessions WHERE user_id = $1',
      [user.rows[0]?.id],
    );
    const rawToken = cookie.replace('catraca_session=', '');
    expect(sessions.rows[0]?.token_hash).toHaveLength(64);
    expect(sessions.rows[0]?.token_hash).not.toBe(rawToken);

    const duplicate = await postForm('/auth/register', {
      name: 'Duplicado F01',
      email: email.toUpperCase(),
      password: 'catraca123',
    });
    expect(duplicate.statusCode).toBe(422);
    expect(duplicate.body).toContain('E-mail já cadastrado');

    const logout = await postForm('/auth/logout', {}, cookie);
    expect(logout.statusCode).toBe(303);
    const afterLogout = await getUrl('/organizer/events', cookie);
    expect(afterLogout.statusCode).toBe(303);

    const wrongPassword = await postForm('/auth/login', {
      email,
      password: 'senha-errada',
    });
    expect(wrongPassword.statusCode).toBe(401);

    const relogin = await postForm('/auth/login', {
      email,
      password: 'catraca123',
    });
    expect(relogin.statusCode).toBe(303);
  });

  it('protege a área de organizador por papel', async () => {
    const organizerCookie = await organizerACookie();
    const list = await getUrl('/organizer/events', organizerCookie);
    expect(list.statusCode).toBe(200);

    const participant = await postForm('/auth/register', {
      name: 'Participante Guard',
      email: 'guard@example.com',
      password: 'catraca123',
    });
    expect(participant.statusCode).toBe(303);
    const participantCookie = sessionCookie(participant);

    const forbidden = await getUrl('/organizer/events', participantCookie);
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.body).toContain('Acesso restrito ao organizador');

    const forbiddenNew = await getUrl('/organizer/events/new', participantCookie);
    expect(forbiddenNew.statusCode).toBe(403);

    const forbiddenManage = await getUrl(
      '/organizer/events/evt_inexistente',
      participantCookie,
    );
    expect(forbiddenManage.statusCode).toBe(403);

    const visitor = await getUrl('/organizer/events');
    expect(visitor.statusCode).toBe(303);
    expect(String(visitor.headers.location)).toContain(
      '/auth/login?next=%2Forganizer%2Fevents',
    );
  });

  it('cria rascunho válido, lista, edita, publica e exibe a gestão', async () => {
    const cookie = await organizerACookie();
    const eventId = await createEvent(cookie, {
      name: 'F01 E1',
      venue: 'Teatro F01',
    });
    expect(eventId.startsWith('evt_')).toBe(true);

    const created = await pool.query<{
      status: string;
      capacity: number;
      price_cents: number;
    }>(
      'SELECT status, capacity, price_cents FROM events WHERE id = $1',
      [eventId],
    );
    expect(created.rows[0]).toEqual({
      status: 'draft',
      capacity: 2,
      price_cents: 10_000,
    });

    const listDraft = await getUrl('/organizer/events', cookie);
    expect(listDraft.statusCode).toBe(200);
    expect(listDraft.body).toContain('F01 E1');
    expect(listDraft.body).toContain('rascunho');

    const edit = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'F01 E1 editado',
        venue: 'Teatro F01',
        startsAt: '2030-02-15T21:00',
        capacity: '4',
        price: '120.00',
      },
      cookie,
    );
    expect(edit.statusCode).toBe(303);

    const updated = await pool.query<{
      name: string;
      capacity: number;
      price_cents: number;
    }>('SELECT name, capacity, price_cents FROM events WHERE id = $1', [
      eventId,
    ]);
    expect(updated.rows[0]).toEqual({
      name: 'F01 E1 editado',
      capacity: 4,
      price_cents: 12_000,
    });

    const publish = await postForm(
      `/organizer/events/${eventId}/publish`,
      {},
      cookie,
    );
    expect(publish.statusCode).toBe(303);

    const published = await pool.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1',
      [eventId],
    );
    expect(published.rows[0]?.status).toBe('published');

    const republish = await postForm(
      `/organizer/events/${eventId}/publish`,
      {},
      cookie,
    );
    expect(republish.statusCode).toBe(409);

    const page = await getUrl(`/organizer/events/${eventId}`, cookie);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('F01 E1 editado');
    expect(page.body).toContain('Teatro F01');
    expect(page.body).toContain('publicado');
    expect(page.body).toContain('id="event-operations"');
    expect(page.body).toContain('name="capacity"');
  });

  it('rejeita criações inválidas sem gravar', async () => {
    const cookie = await organizerACookie();
    const cases: Array<Record<string, string>> = [
      { startsAt: '2020-01-01T10:00' },
      { capacity: '0' },
      { capacity: '1.5' },
      { price: '0' },
      { price: '100.001' },
      { name: '' },
      { venue: '' },
    ];

    for (const [index, overrides] of cases.entries()) {
      const response = await postForm(
        '/organizer/events',
        {
          name: `F01 invalido ${index}`,
          venue: 'Local',
          startsAt: '2030-01-01T10:00',
          capacity: '2',
          price: '100.00',
          ...overrides,
        },
        cookie,
      );
      expect(response.statusCode).toBe(422);
    }

    const count = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM events',
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it('rejeita data passada na edição sem alterar o evento', async () => {
    const cookie = await organizerACookie();
    const eventId = await createEvent(cookie);

    const before = await pool.query<{ starts_at: Date }>(
      'SELECT starts_at FROM events WHERE id = $1',
      [eventId],
    );

    const edit = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Evento de teste',
        venue: 'Teatro de teste',
        startsAt: '2020-01-01T10:00',
        capacity: '2',
        price: '100.00',
      },
      cookie,
    );
    expect(edit.statusCode).toBe(422);

    const after = await pool.query<{ starts_at: Date }>(
      'SELECT starts_at FROM events WHERE id = $1',
      [eventId],
    );
    expect(after.rows[0]?.starts_at.toISOString()).toBe(
      before.rows[0]?.starts_at.toISOString(),
    );
  });

  it('não edita nem republica evento cancelado', async () => {
    const cookie = await organizerACookie();
    const eventId = await createEvent(cookie);
    await postForm(`/organizer/events/${eventId}/publish`, {}, cookie);
    await pool.query(
      "UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1",
      [eventId],
    );

    const edit = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Nao pode editar',
        venue: 'Teatro de teste',
        startsAt: '2030-01-15T21:00',
        capacity: '2',
        price: '100.00',
      },
      cookie,
    );
    expect(edit.statusCode).toBe(409);

    const name = await pool.query<{ name: string }>(
      'SELECT name FROM events WHERE id = $1',
      [eventId],
    );
    expect(name.rows[0]?.name).toBe('Evento de teste');

    const publish = await postForm(
      `/organizer/events/${eventId}/publish`,
      {},
      cookie,
    );
    expect(publish.statusCode).toBe(409);
  });

  it('respeita o piso de lotação e preserva o preço pago', async () => {
    const cookie = await organizerACookie();
    const eventId = await createEvent(cookie, { capacity: '2' });
    await postForm(`/organizer/events/${eventId}/publish`, {}, cookie);

    await insertTicket(eventId, 'F01PEND1', 'pending');
    await insertTicket(eventId, 'F01CONF1', 'confirmed');

    const reduce = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Evento de teste',
        venue: 'Teatro de teste',
        startsAt: '2030-01-15T21:00',
        capacity: '1',
        price: '100.00',
      },
      cookie,
    );
    expect(reduce.statusCode).toBe(422);
    expect(reduce.body).toContain(
      'Lotação não pode ser menor que as vagas ocupadas',
    );

    const stillTwo = await pool.query<{ capacity: number }>(
      'SELECT capacity FROM events WHERE id = $1',
      [eventId],
    );
    expect(stillTwo.rows[0]?.capacity).toBe(2);

    const increase = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Evento de teste',
        venue: 'Teatro de teste',
        startsAt: '2030-01-15T21:00',
        capacity: '3',
        price: '100.00',
      },
      cookie,
    );
    expect(increase.statusCode).toBe(303);

    const newPrice = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Evento de teste',
        venue: 'Teatro de teste',
        startsAt: '2030-01-15T21:00',
        capacity: '3',
        price: '150.00',
      },
      cookie,
    );
    expect(newPrice.statusCode).toBe(303);

    const event = await pool.query<{ capacity: number; price_cents: number }>(
      'SELECT capacity, price_cents FROM events WHERE id = $1',
      [eventId],
    );
    expect(event.rows[0]).toEqual({ capacity: 3, price_cents: 15_000 });

    const paid = await pool.query<{ price_paid_cents: number }>(
      'SELECT DISTINCT price_paid_cents FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(paid.rows).toEqual([{ price_paid_cents: 10_000 }]);
  });

  it('isola os eventos entre organizadores e bloqueia outros papéis', async () => {
    const cookieA = await organizerACookie();
    const eventId = await createEvent(cookieA, {
      name: 'Evento privado de A',
      venue: 'Sala secreta',
    });
    const cookieB = await login('organizador.b@catraca.local');

    const listB = await getUrl('/organizer/events', cookieB);
    expect(listB.statusCode).toBe(200);
    expect(listB.body).not.toContain('Evento privado de A');

    const directB = await getUrl(`/organizer/events/${eventId}`, cookieB);
    expect(directB.statusCode).toBe(404);
    expect(directB.body).not.toContain('Evento privado de A');
    expect(directB.body).not.toContain('Sala secreta');

    const editB = await postForm(
      `/organizer/events/${eventId}`,
      {
        name: 'Tentativa B',
        venue: 'Outro local',
        startsAt: '2030-03-01T10:00',
        capacity: '4',
        price: '120.00',
      },
      cookieB,
    );
    expect(editB.statusCode).toBe(404);

    const publishB = await postForm(
      `/organizer/events/${eventId}/publish`,
      {},
      cookieB,
    );
    expect(publishB.statusCode).toBe(404);

    const unchanged = await pool.query<{ name: string }>(
      'SELECT name FROM events WHERE id = $1',
      [eventId],
    );
    expect(unchanged.rows[0]?.name).toBe('Evento privado de A');

    const eventB = await createEvent(cookieB, { name: 'Evento de B' });
    const listA = await getUrl('/organizer/events', cookieA);
    expect(listA.body).toContain('Evento privado de A');
    expect(listA.body).not.toContain('Evento de B');
    expect(eventB.startsWith('evt_')).toBe(true);
  });

  it('suporta publicação concorrente e cadastro duplicado concorrente', async () => {
    const cookie = await organizerACookie();
    const eventId = await createEvent(cookie);

    const [publishOne, publishTwo] = await Promise.all([
      postForm(`/organizer/events/${eventId}/publish`, {}, cookie),
      postForm(`/organizer/events/${eventId}/publish`, {}, cookie),
    ]);
    expect(
      [publishOne.statusCode, publishTwo.statusCode].sort((a, b) => a - b),
    ).toEqual([303, 409]);

    const published = await pool.query<{ status: string }>(
      'SELECT status FROM events WHERE id = $1',
      [eventId],
    );
    expect(published.rows[0]?.status).toBe('published');

    const email = 'concorrente@example.com';
    const [first, second] = await Promise.all([
      postForm('/auth/register', {
        name: 'Concorrente 1',
        email,
        password: 'catraca123',
      }),
      postForm('/auth/register', {
        name: 'Concorrente 2',
        email,
        password: 'catraca123',
      }),
    ]);
    expect([first.statusCode, second.statusCode].sort((a, b) => a - b)).toEqual([
      303, 422,
    ]);

    const count = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM users WHERE email = $1',
      [email],
    );
    expect(count.rows[0]?.count).toBe(1);
  });

  it('ignora next externo no login e respeita caminho local', async () => {
    const external = await postForm('/auth/login', {
      email: 'organizador.a@catraca.local',
      password: 'catraca123',
      next: 'https://evil.example/roubo',
    });
    expect(external.statusCode).toBe(303);
    expect(String(external.headers.location)).toBe('/organizer/events');

    const local = await postForm('/auth/login', {
      email: 'organizador.a@catraca.local',
      password: 'catraca123',
      next: '/organizer/events/new',
    });
    expect(local.statusCode).toBe(303);
    expect(String(local.headers.location)).toBe('/organizer/events/new');

    const participant = await postForm('/auth/login', {
      email: 'participante@catraca.local',
      password: 'catraca123',
    });
    expect(participant.statusCode).toBe(303);
    expect(String(participant.headers.location)).toBe('/');
  });
});
