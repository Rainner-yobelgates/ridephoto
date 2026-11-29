import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function tokenContext(photographerId: string, generation: string, domain = 'ridephoto-drive-v1'): Buffer {
  return Buffer.from(JSON.stringify([domain, photographerId, generation]));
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
  function decrypt(domain?: string) {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(tokenContext(photographerId, generation, domain));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  }

  try {
    return decrypt();
  } catch {
    // Existing OAuth grants use the previous authenticated context until refreshed.
    return decrypt('rideshot-drive-v1');
  }
}
