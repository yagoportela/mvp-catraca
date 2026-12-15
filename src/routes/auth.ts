import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { AppConfig } from '../config';
import {
  normalizeEmail,
  parseRegistration,
  safeNextPath,
} from '../domain/eventInput';
import {
  SESSION_COOKIE,
  createSession,
  deleteSession,
  type SessionUser,
} from '../auth/session';
import { hashPassword, verifyPassword } from '../auth/password';
import { opaqueId } from '../ids';
import { sendPage, redirect } from '../http/pages';
import { sessionCookieOptions } from '../http/guards';

export interface AuthRouteDependencies {
  pool: Pool;
  config: AppConfig;
}

interface LoginUserRow extends SessionUser {
  password_hash: string;
}

function bodyOf(request: FastifyRequest): Record<string, unknown> {
  if (
    request.body &&
    typeof request.body === 'object' &&
    !Array.isArray(request.body)
  ) {
    return request.body as Record<string, unknown>;
  }
  return {};
}

function stringField(
  source: Record<string, unknown>,
  key: string,
): string {
  const value = source[key];
  return typeof value === 'string' ? value : '';
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

function defaultHome(user: SessionUser): string {
  return user.role === 'organizer' ? '/organizer/events' : '/';
}

export function registerAuthRoutes(
  app: FastifyInstance,
  dependencies: AuthRouteDependencies,
): void {
  const { pool, config } = dependencies;
  const cookieOptions = sessionCookieOptions(config);

  app.get('/auth/login', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const next = safeNextPath(query.next);
    return sendPage(reply, 200, 'login', {
      title: 'Entrar',
      user: request.user,
      values: { email: '' },
      error: null,
      next,
    });
  });

  app.post('/auth/login', async (request, reply) => {
    const body = bodyOf(request);
    const email = normalizeEmail(stringField(body, 'email'));
    const password = stringField(body, 'password');
    const next = safeNextPath(body.next);

    const { rows } = await pool.query<LoginUserRow>(
      `SELECT id, name, email, role, password_hash
         FROM users
        WHERE lower(email) = lower($1)`,
      [email],
    );
    const user = rows[0];
    const valid =
      user !== undefined && (await verifyPassword(password, user.password_hash));

    if (!valid || !user) {
      return sendPage(reply, 401, 'login', {
        title: 'Entrar',
        user: null,
        values: { email },
        error: 'E-mail ou senha inválidos',
        next,
      });
    }

    if (request.sessionToken) {
      await deleteSession(pool, request.sessionToken);
    }
    const session = await createSession(pool, user.id);
    reply.setCookie(SESSION_COOKIE, session.token, cookieOptions);

    return redirect(reply, next ?? defaultHome(user));
  });

  app.get('/auth/register', async (request, reply) => {
    return sendPage(reply, 200, 'register', {
      title: 'Criar conta',
      user: request.user,
      values: { name: '', email: '' },
      errors: {},
    });
  });

  app.post('/auth/register', async (request, reply) => {
    const body = bodyOf(request);
    const parsed = parseRegistration(body);

    if (!parsed.ok) {
      return sendPage(reply, 422, 'register', {
        title: 'Criar conta',
        user: null,
        values: parsed.values,
        errors: parsed.errors,
      });
    }

    const userId = opaqueId('usr');
    try {
      await pool.query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'participant')`,
        [
          userId,
          parsed.value.name,
          parsed.value.email,
          await hashPassword(parsed.value.password),
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        return sendPage(reply, 422, 'register', {
          title: 'Criar conta',
          user: null,
          values: { name: parsed.value.name, email: parsed.value.email },
          errors: { email: 'E-mail já cadastrado' },
        });
      }
      throw error;
    }

    const session = await createSession(pool, userId);
    reply.setCookie(SESSION_COOKIE, session.token, cookieOptions);
    return redirect(reply, '/');
  });

  app.post('/auth/logout', async (request, reply) => {
    if (request.sessionToken) {
      await deleteSession(pool, request.sessionToken);
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return redirect(reply, '/');
  });
}
