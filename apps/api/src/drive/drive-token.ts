import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function tokenContext(photographerId: string, generation: string): Buffer {
  return Buffer.from(JSON.stringify(['rideshot-drive-v1', photographerId, generation]));
}

export function sealRefreshToken(token: string, key: Buffer, photographerId: string, generation: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(tokenContext(photographerId, generation));
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url');
}

export function openRefreshToken(ciphertext: string, key: Buffer, photographerId: string, generation: string): string {
  const bytes = Buffer.from(ciphertext, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(tokenContext(photographerId, generation));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}
