import type { FastifyReply } from 'fastify';
import { renderPage } from './render';

export async function sendPage(
  reply: FastifyReply,
  statusCode: number,
  view: string,
  data: Record<string, unknown>,
): Promise<FastifyReply> {
  const html = await renderPage(view, data);
  return reply
    .code(statusCode)
    .type('text/html; charset=utf-8')
    .send(html);
}

export async function sendErrorPage(
  reply: FastifyReply,
  statusCode: number,
  message: string,
): Promise<FastifyReply> {
  return sendPage(reply, statusCode, 'error', {
    title: statusCode === 404 ? 'Página não encontrada' : 'Erro',
    statusCode,
    message,
  });
}

export function redirect(
  reply: FastifyReply,
  location: string,
  statusCode = 303,
): FastifyReply {
  return reply.code(statusCode).header('location', location).send();
}
