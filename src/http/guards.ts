import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config';
import type { SessionUser } from '../auth/session';
import { sendErrorPage } from './pages';

export interface SessionCookieOptions {
  path: string;
  httpOnly: boolean;
  sameSite: 'lax';
  secure: boolean;
  maxAge: number;
}

export function sessionCookieOptions(config: AppConfig): SessionCookieOptions {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.sessionCookieSecure,
    maxAge: 7 * 24 * 60 * 60,
  };
}

export function loginUrlFor(request: FastifyRequest): string {
  return `/auth/login?next=${encodeURIComponent(request.url)}`;
}

export async function requireOrganizer(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<SessionUser | null> {
  if (!request.user) {
    reply.code(303).header('location', loginUrlFor(request)).send();
    return null;
  }

  if (request.user.role !== 'organizer') {
    await sendErrorPage(reply, 403, 'Acesso restrito ao organizador');
    return null;
  }

  return request.user;
}
