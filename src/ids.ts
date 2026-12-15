import { randomBytes } from 'node:crypto';

export function opaqueId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function ticketCode(length = 8): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let index = 0; index < length; index += 1) {
    const byte = bytes[index] ?? 0;
    const position = byte % CODE_ALPHABET.length;
    code += CODE_ALPHABET.charAt(position);
  }
  return code;
}
