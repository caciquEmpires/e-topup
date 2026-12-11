import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// La clé de reprise peut appartenir à une ligne filtrée. Elle ne doit pas être lisible dans l’URL.
export function encodePageCursor(position: string, context: string, key: Buffer) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(position, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

export function decodePageCursor(cursor: string, context: string, key: Buffer): string | null {
  try {
    const bytes = Buffer.from(cursor, 'base64url');
    if (bytes.length <= 28 || bytes.toString('base64url') !== cursor) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  } catch { return null; }
}
