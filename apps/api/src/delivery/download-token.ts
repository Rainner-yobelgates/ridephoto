import { createHmac, timingSafeEqual } from 'node:crypto';

const ttlSeconds = 300;
const tokenPattern = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;

export type DownloadIdentity = { buyerId: string; orderId: string; itemId: string };

function signature({ buyerId, orderId, itemId }: DownloadIdentity, key: Buffer, expires: number) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['ridephoto-original-download:v1', buyerId, orderId, itemId, expires]))
    .digest();
}

export function signDownload(identity: DownloadIdentity, key: Buffer, now = Date.now()) {
  const expires = Math.floor(now / 1000) + ttlSeconds;
  return { token: `${expires}.${signature(identity, key, expires).toString('base64url')}`, expiresAt: new Date(expires * 1000).toISOString() };
}

export function verifyDownload(identity: DownloadIdentity, key: Buffer, token: unknown, now = Date.now()) {
  const match = typeof token === 'string' && tokenPattern.exec(token);
  if (!match) return false;
  const expires = Number(match[1]);
  if (expires <= Math.floor(now / 1000)) return false;
  const supplied = Buffer.from(match[2], 'base64url');
  return supplied.toString('base64url') === match[2] && timingSafeEqual(supplied, signature(identity, key, expires));
}
