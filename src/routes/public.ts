import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { sendPage } from '../http/pages';

export interface PublicRouteDependencies {
  pool: Pool;
  expectedMigrations: string[];
}

export function registerPublicRoutes(
  app: FastifyInstance,
  dependencies: PublicRouteDependencies,
): void {
  app.get('/', async (request, reply) => {
    return sendPage(reply, 200, 'home', {
      title: 'Catraca',
      user: request.user,
    });
  });

  app.get('/health', async () => {
    return { status: 'ok' };
  });

  app.get('/health/ready', async (_request, reply) => {
    try {
      await dependencies.pool.query('SELECT 1');
      const { rows } = await dependencies.pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations',
      );
      const applied = new Set(rows.map((row) => row.version));
      const missing = dependencies.expectedMigrations.filter(
        (version) => !applied.has(version),
      );
      if (missing.length > 0) {
        return reply.code(503).send({ status: 'unavailable' });
      }
      return reply.code(200).send({ status: 'ready' });
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
