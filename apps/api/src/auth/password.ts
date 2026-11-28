import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const keyLength = 64;
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return ['scrypt-v1', salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, storedHash?: string): Promise<boolean> {
  const hash = /^scrypt-v1\$([\w-]{22})\$([\w-]{86})$/.exec(storedHash ?? '');
  // Perform the same password derivation for unknown accounts.
  const salt = hash ? Buffer.from(hash[1], 'base64url') : Buffer.alloc(16);
  const expected = hash ? Buffer.from(hash[2], 'base64url') : Buffer.alloc(keyLength);
  const key = await deriveKey(password, salt);
  return timingSafeEqual(key, expected) && hash !== null;
}
