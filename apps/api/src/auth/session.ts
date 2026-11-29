import { createHash, randomBytes } from 'node:crypto';

export const sessionCookie = 'ridephoto_session';
const lifetimeSeconds = 7 * 24 * 60 * 60;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(now = new Date()) {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(now.getTime() + lifetimeSeconds * 1000),
  };
}

export function readSessionToken(cookie: string | undefined): string | undefined {
  const prefix = sessionCookie + '=';
  const matches = cookie?.split(';').map(field => field.trim()).filter(field => field.startsWith(prefix));
  const token = matches?.length === 1 ? matches[0].slice(prefix.length) : '';
  return tokenPattern.test(token) ? token : undefined;
}

export function cookieHeader(token: string, env = process.env): string {
  const secure = env.AUTH_COOKIE_SECURE === undefined
    ? env.NODE_ENV !== 'development'
    : env.AUTH_COOKIE_SECURE !== 'false';
  const maxAge = token ? lifetimeSeconds : 0;
  return `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
