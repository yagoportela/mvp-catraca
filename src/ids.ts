import { randomBytes } from 'node:crypto';

export function opaqueId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ticketCode(length = 10): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let index = 0; index < length; index += 1) {
    const byte = bytes[index] ?? 0;
    const position = byte % CODE_ALPHABET.length;
    code += CODE_ALPHABET.charAt(position);
  }
  return code;
}
