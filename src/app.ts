import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import type { Pool } from 'pg';
import type { AppConfig } from './config';
import { SESSION_COOKIE, loadSessionUser } from './auth/session';
import { expectedMigrationVersions } from './migrations';
import { sendErrorPage } from './http/pages';
import { registerPublicRoutes } from './routes/public';
import { registerAuthRoutes } from './routes/auth';
import { registerOrganizerRoutes } from './routes/organizerEvents';
import { registerStoreRoutes } from './routes/store';
import { partnerApiRoutes } from './routes/partnerApi';
import { SimulatedGateway } from './gateway/simulator';
import { createPurchaseService } from './services/purchase';

export interface BuildServerOptions {
  pool: Pool;
  config: AppConfig;
  logger?: boolean;
}

export async function buildServer(
  options: BuildServerOptions,
): Promise<FastifyInstance> {
  const { pool, config } = options;
  const migrationsDir = path.join(process.cwd(), 'migrations');
  const expectedMigrations = await expectedMigrationVersions(migrationsDir);

  const app = Fastify({
    logger:
      options.logger ??
      (config.nodeEnv === 'test'
        ? false
        : {
            level: 'info',
            redact: [
              'req.headers.cookie',
              'req.headers.authorization',
              'req.headers["x-api-key"]',
              'res.headers["set-cookie"]',
              'password',
              '*.password',
            ],
          }),
    bodyLimit: 64 * 1024,
    trustProxy: false,
  });

  await app.register(cookie);
  await app.register(formbody);

  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', null);

  app.addHook('onRequest', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) {
      return;
    }

    request.sessionToken = token;
    const user = await loadSessionUser(pool, token);
    if (!user) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return;
    }
    request.user = user;
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
  });

  registerPublicRoutes(app, { pool, expectedMigrations });
  registerAuthRoutes(app, { pool, config });
  registerOrganizerRoutes(app, { pool });

  const gateway = new SimulatedGateway(pool, app.log);
  app.addHook('onClose', async () => {
    gateway.close();
  });
  const purchaseService = createPurchaseService({
    pool,
    gateway,
    gatewayDelayScale: config.gatewayDelayScale,
    logger: app.log,
  });
  registerStoreRoutes(app, { pool, purchaseService });
  await app.register(partnerApiRoutes, {
    prefix: '/api/partner',
    pool,
    purchaseService,
  });

  app.setNotFoundHandler(async (request, reply) => {
    if (
      request.url === '/api/partner' ||
      request.url.startsWith('/api/partner/') ||
      request.url.startsWith('/api/partner?')
    ) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return sendErrorPage(reply, 404, 'Página não encontrada');
  });

  app.setErrorHandler(async (error, request, reply) => {
    request.log.error({ err: error }, 'Erro na requisição');
    if (reply.sent) {
      return;
    }

    const errorStatusCode =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;

    if (
      request.url === '/api/partner' ||
      request.url.startsWith('/api/partner/') ||
      request.url.startsWith('/api/partner?')
    ) {
      if (errorStatusCode === 400 || errorStatusCode === 415) {
        return reply.code(422).send({ error: 'invalid_request' });
      }
      if (errorStatusCode === 413) {
        return reply.code(413).send({ error: 'invalid_request' });
      }
      if (errorStatusCode >= 400 && errorStatusCode < 500) {
        return reply.code(errorStatusCode).send({
          error: errorStatusCode === 404 ? 'not_found' : 'invalid_request',
        });
      }
      return reply.code(500).send({ error: 'internal_error' });
    }

    const statusCode =
      errorStatusCode >= 400 && errorStatusCode < 500
        ? errorStatusCode
        : 500;

    if (statusCode === 500) {
      return sendErrorPage(reply, 500, 'Erro interno do servidor');
    }

    return sendErrorPage(
      reply,
      statusCode,
      statusCode === 404 ? 'Página não encontrada' : 'Requisição inválida',
    );
  });

  return app;
}
